// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {Rounds} from "../src/Rounds.sol";
import {IPriceSource} from "../src/IPriceSource.sol";
import {ClTwapSource} from "../src/ClTwapSource.sol";
import {SignedPriceSource} from "../src/SignedPriceSource.sol";

contract MockSource is IPriceSource {
    bool public ok = true;
    mapping(uint32 => uint256) public priceAt;

    function setOk(bool next) external {
        ok = next;
    }

    function setPrice(uint32 endTime, uint256 price) external {
        priceAt[endTime] = price;
    }

    function consult(bytes32, uint32 endTime, uint32, bytes calldata) external view returns (bool, uint256) {
        if (!ok || priceAt[endTime] == 0) return (false, 0);
        return (true, priceAt[endTime]);
    }
}

contract MockClPool {
    int24 public tickA;
    int24 public tickB;
    uint32 public since;
    uint128 public liquidity = 1_000_000;
    bool public revertObserve;

    constructor(int24 tick) {
        tickB = tick;
    }

    function setConstant(int24 tick) external {
        since = 0;
        tickB = tick;
    }

    function setSegment(int24 beforeTick, int24 afterTick, uint32 since_) external {
        tickA = beforeTick;
        tickB = afterTick;
        since = since_;
    }

    function setLiquidity(uint128 next) external {
        liquidity = next;
    }

    function setRevert(bool next) external {
        revertObserve = next;
    }

    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidity)
    {
        if (revertObserve) revert("OLD");
        tickCumulatives = new int56[](secondsAgos.length);
        secondsPerLiquidity = new uint160[](secondsAgos.length);
        uint32 nowT = uint32(block.timestamp);
        for (uint256 i; i < secondsAgos.length; i++) {
            tickCumulatives[i] = _cum(nowT - secondsAgos[i]);
        }
    }

    function _cum(uint32 t) internal view returns (int56) {
        if (since == 0 || t <= since) {
            int24 tick = since == 0 ? tickB : tickA;
            return int56(tick) * int56(uint56(t));
        }
        return int56(tickA) * int56(uint56(since)) + int56(tickB) * int56(uint56(t - since));
    }
}

contract ReenterToken {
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
            rounds.bet(asset, true, 1, "");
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
    int24 constant BASE = 235530;
    bytes32 constant HYPE = keccak256("HYPE");

    QuoteToken quote;
    MockSource source;
    Rounds rounds;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public {
        quote = new QuoteToken(false);
        source = new MockSource();
        rounds = new Rounds(address(quote));
        rounds.addAsset(HYPE, "HYPE", address(source), 5 minutes, 10e6, 1_000e6);
        quote.mint(alice, 100e6);
        quote.mint(bob, 100e6);
        vm.prank(alice);
        quote.approve(address(rounds), type(uint256).max);
        vm.prank(bob);
        quote.approve(address(rounds), type(uint256).max);
    }

    function _open(uint256 t) internal returns (uint64 start) {
        vm.warp(t);
        start = rounds.currentStart();
        source.setPrice(uint32(start), 50e18);
        source.setPrice(uint32(start + 5 minutes), 60e18);
    }

    function test_winnerIsPaidAndKeeperIsCapped() public {
        uint64 start = _open(30_000);
        vm.prank(alice);
        rounds.bet(HYPE, true, 5e6, "");
        vm.prank(bob);
        rounds.bet(HYPE, false, 5e6, "");
        vm.warp(start + 5 minutes);
        uint256 keeperBefore = quote.balanceOf(address(this));
        rounds.settle(HYPE, start, "");
        (, , , uint256 startPrice, uint256 pot, uint8 status) = rounds.rounds(HYPE, start);
        assertEq(status, 1);
        assertEq(startPrice, 50e18);
        assertEq(quote.balanceOf(address(this)) - keeperBefore, 50_000);
        assertEq(pot, 10e6 - 50_000);
        vm.prank(alice);
        rounds.claim(HYPE, start);
        assertEq(quote.balanceOf(alice), 100e6 - 5e6 + pot);
    }

    function test_oneSidedRoundRefunds() public {
        uint64 start = _open(30_000);
        vm.prank(alice);
        rounds.bet(HYPE, true, 4e6, "");
        quote.mint(address(this), 1e6);
        quote.approve(address(rounds), 1e6);
        rounds.donate(HYPE, 1e6);
        vm.warp(start + 5 minutes);
        rounds.settle(HYPE, start, "");
        (, , , , , uint8 status) = rounds.rounds(HYPE, start);
        assertEq(status, 3);
        (, , , , , uint256 bonus, , ) = rounds.assets(HYPE);
        assertEq(bonus, 1e6);
        vm.prank(alice);
        rounds.claim(HYPE, start);
        assertEq(quote.balanceOf(alice), 100e6);
    }

    function test_stalePriceRefunds() public {
        uint64 start = _open(30_000);
        vm.prank(alice);
        rounds.bet(HYPE, true, 2e6, "");
        vm.prank(bob);
        rounds.bet(HYPE, false, 3e6, "");
        source.setOk(false);
        vm.warp(start + 5 minutes);
        rounds.settle(HYPE, start, "");
        (, , , , , uint8 status) = rounds.rounds(HYPE, start);
        assertEq(status, 3);
        vm.prank(bob);
        rounds.claim(HYPE, start);
        assertEq(quote.balanceOf(bob), 100e6);
    }

    function test_reentrancyOnBetIsBlocked() public {
        ReenterToken bad = new ReenterToken();
        MockSource badSource = new MockSource();
        Rounds victim = new Rounds(address(bad));
        victim.addAsset(HYPE, "HYPE", address(badSource), 5 minutes, 10e6, 1_000e6);
        bad.mint(alice, 10e6);
        vm.prank(alice);
        bad.approve(address(victim), type(uint256).max);
        vm.warp(30_000);
        uint64 start = victim.currentStart();
        badSource.setPrice(uint32(start), 50e18);
        bad.arm(victim, HYPE);
        vm.prank(alice);
        vm.expectRevert(Rounds.Reentrancy.selector);
        victim.bet(HYPE, true, 1e6, "");
    }

    function test_walletCapAndPause() public {
        uint64 start = _open(30_000);
        vm.prank(alice);
        vm.expectRevert(Rounds.CapExceeded.selector);
        rounds.bet(HYPE, true, 11e6, "");
        rounds.setAssetPause(HYPE, true);
        vm.prank(alice);
        vm.expectRevert(Rounds.Paused.selector);
        rounds.bet(HYPE, true, 1e6, "");
        rounds.setAssetPause(HYPE, false);
        vm.warp(start + 240);
        vm.prank(alice);
        vm.expectRevert(Rounds.RoundClosed.selector);
        rounds.bet(HYPE, true, 1e6, "");
    }

    function test_betClosesOneMinuteBeforeTheWindowEnds() public {
        uint64 start = _open(30_000);
        vm.warp(start + 239);
        vm.prank(alice);
        rounds.bet(HYPE, true, 1e6, "");
        vm.warp(start + 240);
        vm.prank(bob);
        vm.expectRevert(Rounds.RoundClosed.selector);
        rounds.bet(HYPE, false, 1e6, "");
    }

    function test_twoPoolsAgreeAndAShortSpikeStaysInsideTheBound() public {
        ClTwapSource twap = new ClTwapSource();
        MockClPool a = new MockClPool(BASE);
        MockClPool b = new MockClPool(BASE);
        twap.setFeed(HYPE, address(a), address(b), true, 18, 6, 50, 1);
        vm.warp(10_000);
        (bool ok, uint256 price) = twap.consult(HYPE, uint32(block.timestamp), 5 minutes, "");
        assertTrue(ok);
        assertGt(price, 58e18);
        assertLt(price, 60e18);

        b.setSegment(BASE, BASE + 20, uint32(block.timestamp) - 60);
        (bool spiked,) = twap.consult(HYPE, uint32(block.timestamp), 5 minutes, "");
        assertTrue(spiked);

        b.setConstant(BASE + 80);
        (bool moved,) = twap.consult(HYPE, uint32(block.timestamp), 5 minutes, "");
        assertFalse(moved);
    }

    function test_observeRevertRefundsTheRound() public {
        ClTwapSource twap = new ClTwapSource();
        MockClPool a = new MockClPool(BASE);
        MockClPool b = new MockClPool(BASE);
        twap.setFeed(HYPE, address(a), address(b), true, 18, 6, 50, 1);
        rounds.setSource(HYPE, address(twap));
        vm.warp(30_000);
        uint64 start = rounds.currentStart();
        vm.prank(alice);
        rounds.bet(HYPE, true, 1e6, "");
        vm.prank(bob);
        rounds.bet(HYPE, false, 1e6, "");
        b.setRevert(true);
        vm.warp(start + 5 minutes);
        rounds.settle(HYPE, start, "");
        (, , , , , uint8 status) = rounds.rounds(HYPE, start);
        assertEq(status, 3);
    }

    function test_signedSourceStaysOffUntilTheOwnerEnablesIt() public {
        SignedPriceSource signedSource = new SignedPriceSource();
        uint256 keyA = 0xA11CE;
        uint256 keyB = 0xB0B;
        address signerA = vm.addr(keyA);
        address signerB = vm.addr(keyB);
        uint32 stamp = 30_000;
        uint256 price = 59e18;
        bytes memory payload = _payload(signedSource, keyA, keyB, stamp, price);

        (bool off,) = signedSource.consult(HYPE, stamp, 5 minutes, payload);
        assertFalse(off);

        vm.expectRevert(SignedPriceSource.BadSigner.selector);
        signedSource.setEnabled(true);

        signedSource.setSigner(signerA, true);
        signedSource.setSigner(signerB, true);
        signedSource.setThreshold(2);
        signedSource.setEnabled(true);
        vm.warp(stamp + 1 minutes);
        (bool on, uint256 got) = signedSource.consult(HYPE, stamp, 5 minutes, payload);
        assertTrue(on);
        assertEq(got, price);

        bytes memory one = _payload(signedSource, keyA, keyA, stamp, price);
        (bool short,) = signedSource.consult(HYPE, stamp, 5 minutes, one);
        assertFalse(short);
    }

    function _payload(SignedPriceSource signedSource, uint256 keyA, uint256 keyB, uint32 stamp, uint256 price)
        internal
        view
        returns (bytes memory)
    {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19Ethereum Signed Message:\n32",
                keccak256(abi.encode(block.chainid, address(signedSource), HYPE, price, stamp))
            )
        );
        (uint8 v1, bytes32 r1, bytes32 s1) = vm.sign(keyA, digest);
        (uint8 v2, bytes32 r2, bytes32 s2) = vm.sign(keyB, digest);
        bytes[] memory signatures = new bytes[](2);
        signatures[0] = abi.encodePacked(r1, s1, v1);
        signatures[1] = abi.encodePacked(r2, s2, v2);
        return abi.encode(price, stamp, signatures);
    }
}
