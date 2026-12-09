// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {Rounds} from "../src/Rounds.sol";
import {PoolPrice} from "../src/PoolPrice.sol";

contract PriceHarness {
    function hypeUsdWad(uint160 sqrtPriceX96) external pure returns (uint256) {
        return PoolPrice.hypeUsdWad(sqrtPriceX96);
    }
}

contract MockPool {
    uint160 public sqrtPrice = 608480227056814301624686;
    uint128 public liquidity = 1_000_000;
    constructor(QuoteToken) {}

    function setSqrt(uint160 next) external {
        sqrtPrice = next;
    }

    function extsload(bytes32) external view returns (bytes32) {
        return bytes32(uint256(sqrtPrice));
    }

}

contract ReenterToken {
    string public name = "Bad";
    string public symbol = "BAD";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    Rounds public rounds;
    bytes32 public asset;
    bool public armed;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        if (armed) {
            armed = false;
            rounds.bet(asset, true, 1);
        }
        return true;
    }

    function arm(Rounds rounds_, bytes32 asset_) external {
        rounds = rounds_;
        asset = asset_;
        armed = true;
    }
}

contract RoundsAndSwapTest is Test {
    uint160 constant SQRT = 608480227056814301624686;
    bytes32 constant HYPE = keccak256("HYPE");

    QuoteToken quote;
    MockPool pool;
    Rounds rounds;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public {
        quote = new QuoteToken(false);
        pool = new MockPool(quote);
        rounds = new Rounds(address(quote), address(pool));
        rounds.addAsset(HYPE, "HYPE", bytes32(uint256(1)), true, 18, 0, bytes32(0), 5 minutes, 10e6, 1_000e6, 1);
        quote.mint(alice, 100e6);
        quote.mint(bob, 100e6);
        vm.prank(alice);
        quote.approve(address(rounds), type(uint256).max);
        vm.prank(bob);
        quote.approve(address(rounds), type(uint256).max);
    }

    function _warm() internal {
        uint256 t = 10_000;
        vm.warp(t);
        rounds.record(HYPE);
        for (uint256 i; i < 12; i++) {
            t += 60;
            vm.warp(t);
            rounds.record(HYPE);
        }
    }

    function test_hypePriceMatchesTheLivePool() public {
        uint256 wad = new PriceHarness().hypeUsdWad(SQRT);
        assertEq(wad / 1e16, 5898);
    }

    function test_twapIgnoresAShortSpike() public {
        _warm();
        (bool ok, uint256 before) = rounds.twap(HYPE);
        assertTrue(ok);
        pool.setSqrt(SQRT * 3);
        vm.warp(10_000 + 12 * 60 + 30);
        rounds.record(HYPE);
        vm.warp(10_000 + 12 * 60 + 90);
        (, uint256 afterPrice) = rounds.twap(HYPE);
        assertGt(afterPrice, before);
        assertLt(afterPrice, before * 4);
    }

    function test_fullWindowMovesTheTwap() public {
        _warm();
        pool.setSqrt(SQRT * 2);
        uint256 t = 10_000 + 12 * 60;
        for (uint256 i; i < 8; i++) {
            t += 60;
            vm.warp(t);
            rounds.record(HYPE);
        }
        (, uint256 price) = rounds.twap(HYPE);
        uint256 spiked = PoolPrice.hypeUsdWad(SQRT * 2);
        assertGt(price, spiked * 8 / 10);
    }

    function test_staleWindowRefunds() public {
        _warm();
        vm.warp(10_800);
        rounds.record(HYPE);
        vm.prank(alice);
        rounds.bet(HYPE, true, 1e6);
        vm.prank(bob);
        rounds.bet(HYPE, false, 1e6);
        uint64 start = rounds.currentStart();
        vm.warp(uint256(start) + 5 minutes + 3 minutes);
        rounds.settle(HYPE, start);
        (, , , , , uint8 status) = rounds.rounds(HYPE, start);
        assertEq(status, 3);
        uint256 before = quote.balanceOf(alice);
        vm.prank(alice);
        rounds.claim(HYPE, start);
        assertEq(quote.balanceOf(alice) - before, 1e6);
    }

    function test_oneSidedRoundRefunds() public {
        _warm();
        vm.prank(alice);
        rounds.bet(HYPE, true, 2e6);
        uint64 start = rounds.currentStart();
        vm.warp(uint256(start) + 5 minutes);
        rounds.record(HYPE);
        rounds.settle(HYPE, start);
        (, , , , , uint8 status) = rounds.rounds(HYPE, start);
        assertEq(status, 3);
    }

    function test_winnerIsPaidAndKeeperIsCapped() public {
        _warm();
        vm.prank(alice);
        rounds.bet(HYPE, true, 4e6);
        vm.prank(bob);
        rounds.bet(HYPE, false, 4e6);
        uint64 start = rounds.currentStart();
        pool.setSqrt(SQRT * 2);
        uint256 t = 10_000 + 12 * 60;
        while (t < uint256(start) + 5 minutes + 60) {
            t += 60;
            vm.warp(t);
            rounds.record(HYPE);
        }
        uint256 keeperBefore = quote.balanceOf(address(this));
        rounds.settle(HYPE, start);
        uint256 reward = quote.balanceOf(address(this)) - keeperBefore;
        assertLe(reward, 50_000);
        assertGt(reward, 0);
        uint256 aliceBefore = quote.balanceOf(alice);
        vm.prank(alice);
        rounds.claim(HYPE, start);
        assertGt(quote.balanceOf(alice), aliceBefore);
        vm.prank(bob);
        rounds.claim(HYPE, start);
        assertEq(quote.balanceOf(bob), 100e6 - 4e6);
    }

    function test_walletCapAndPause() public {
        _warm();
        vm.prank(alice);
        vm.expectRevert(Rounds.CapExceeded.selector);
        rounds.bet(HYPE, true, 11e6);
        rounds.setAssetPause(HYPE, true);
        vm.prank(alice);
        vm.expectRevert(Rounds.Paused.selector);
        rounds.bet(HYPE, true, 1e6);
    }

    function test_reentrancyOnBetIsBlocked() public {
        ReenterToken bad = new ReenterToken();
        MockPool badPool = new MockPool(quote);
        Rounds victim = new Rounds(address(bad), address(badPool));
        victim.addAsset(HYPE, "HYPE", bytes32(uint256(1)), true, 18, 0, bytes32(0), 5 minutes, 10e6, 1_000e6, 1);
        bad.mint(alice, 10e6);
        vm.prank(alice);
        bad.approve(address(victim), type(uint256).max);
        uint256 t = 10_000;
        vm.warp(t);
        victim.record(HYPE);
        for (uint256 i; i < 12; i++) {
            t += 60;
            vm.warp(t);
            victim.record(HYPE);
        }
        bad.arm(victim, HYPE);
        vm.prank(alice);
        vm.expectRevert(Rounds.Reentrancy.selector);
        victim.bet(HYPE, true, 1e6);
    }
}
