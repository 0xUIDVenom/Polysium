// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {Rounds} from "../src/Rounds.sol";
import {IPriceSource, PriceStatus} from "../src/IPriceSource.sol";
import {ClTwapSource} from "../src/ClTwapSource.sol";
import {SignedPriceSource} from "../src/SignedPriceSource.sol";
import {FeeReserve} from "../src/FeeReserve.sol";

contract MockSource is IPriceSource {
    uint8 public status = PriceStatus.OK;
    uint256 public startP = 50e18;
    uint256 public endP = 60e18;

    function set(uint8 status_, uint256 start_, uint256 end_) external {
        status = status_;
        startP = start_;
        endP = end_;
    }

    function kind() external pure returns (uint8) {
        return 1;
    }

    function snapshot(bytes32) external pure returns (bytes memory) {
        return hex"01";
    }

    function quote(bytes memory, bytes32, uint32, uint32, bytes calldata) external view returns (uint8, uint256, uint256) {
        return (status, startP, endP);
    }
}

contract MockClPool {
    int24 public early = 235530;
    int24 public late = 235530;
    uint32 public cut;
    uint128 public inRange = 1_000_000;
    bool public revertObserve;

    function liquidity() external pure returns (uint128) {
        return 0;
    }

    function set(int24 early_, int24 late_, uint32 cut_) external {
        early = early_;
        late = late_;
        cut = cut_;
    }

    function setInRange(uint128 next) external {
        inRange = next;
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
            uint32 t = nowT - secondsAgos[i];
            tickCumulatives[i] = _cum(t);
            secondsPerLiquidity[i] = uint160((uint256(t) << 128) / inRange);
        }
    }

    function _cum(uint32 t) internal view returns (int56) {
        if (cut == 0 || t <= cut) return int56(early) * int56(uint56(t));
        return int56(early) * int56(uint56(cut)) + int56(late) * int56(uint56(t - cut));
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
            rounds.bet(asset, lock, true, 1, "");
        }
        return true;
    }

    uint64 public lock;

    function arm(Rounds rounds_, bytes32 asset_, uint64 lock_) external {
        rounds = rounds_;
        asset = asset_;
        lock = lock_;
        armed = true;
    }
}

contract RoundsAndSwapTest is Test {
    int24 constant BASE = 235530;
    bytes32 constant HYPE = keccak256("HYPE");
    uint32 constant W = 300;

    QuoteToken quote;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public {
        quote = new QuoteToken(false);
        quote.mint(alice, 100e6);
        quote.mint(bob, 100e6);
    }

    function _market(address source) internal returns (Rounds rounds) {
        rounds = new Rounds(address(quote), address(new FeeReserve(address(quote), address(this))));
        rounds.addAsset(HYPE, "HYPE", source, W, 10, 2_000_000, 8_000_000);
        vm.prank(alice);
        quote.approve(address(rounds), type(uint256).max);
        vm.prank(bob);
        quote.approve(address(rounds), type(uint256).max);
    }

    function _open(Rounds rounds) internal returns (uint64 lock) {
        vm.warp(10_000);
        lock = rounds.nextLock(HYPE);
    }

    function test_winnerIsPaidAndKeeperIsCapped() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 2_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 2_000_000, "");
        quote.mint(address(this), 2_000_000);
        quote.approve(address(rounds), 2_000_000);
        rounds.donate(HYPE, 2_000_000);
        vm.warp(lock + 600);
        uint256 before = quote.balanceOf(address(this));
        rounds.settle(HYPE, lock, "");
        (, , , uint256 startPrice, uint256 endPrice, uint256 pot, uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 1);
        assertEq(startPrice, 50e18);
        assertEq(endPrice, 60e18);
        assertEq(quote.balanceOf(address(this)) - before, 38_800);
        assertEq(quote.balanceOf(rounds.reserve()), 120_000);
        assertEq(pot, 4_000_000 - 120_000 - 38_800);
        vm.prank(alice);
        rounds.claim(HYPE, lock);
        assertEq(quote.balanceOf(alice), 100e6 - 2_000_000 + pot);
    }

    function test_oneSidedRoundRefunds() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.warp(lock);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
        assertEq(quote.balanceOf(rounds.reserve()), 0);
        vm.prank(alice);
        rounds.claim(HYPE, lock);
        assertEq(quote.balanceOf(alice), 100e6);
    }

    function test_exactEqualityRefunds() public {
        MockSource source = new MockSource();
        source.set(PriceStatus.OK, 50e18, 50e18);
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
    }

    function test_tieBelowMinMoveRefunds() public {
        MockSource source = new MockSource();
        source.set(PriceStatus.OK, 50e18, 50e18 + (50e18 * 5) / 10_000);
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
    }

    function test_pauseRefundsInsteadOfPaying() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        rounds.setAssetPause(HYPE, true);
        vm.prank(alice);
        vm.expectRevert(Rounds.Paused.selector);
        rounds.bet(HYPE, lock, true, 1, "");
        vm.expectRevert(Rounds.TooEarly.selector);
        rounds.settle(HYPE, lock, "");
        vm.warp(lock);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
    }

    function test_reentrancyOnBetIsBlocked() public {
        ReenterToken bad = new ReenterToken();
        MockSource source = new MockSource();
        Rounds rounds = new Rounds(address(bad), address(new FeeReserve(address(bad), address(this))));
        rounds.addAsset(HYPE, "HYPE", address(source), W, 10, 2_000_000, 8_000_000);
        bad.mint(alice, 10e6);
        vm.prank(alice);
        bad.approve(address(rounds), type(uint256).max);
        vm.warp(10_000);
        uint64 lock = rounds.nextLock(HYPE);
        vm.warp(lock - 10);
        bad.arm(rounds, HYPE, uint64(lock));
        vm.prank(alice);
        vm.expectRevert(Rounds.Reentrancy.selector);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
    }

    function test_launchCapsAndWalletCap() public {
        MockSource source = new MockSource();
        Rounds rounds = new Rounds(address(quote), address(new FeeReserve(address(quote), address(this))));
        vm.expectRevert(Rounds.CapExceeded.selector);
        rounds.addAsset(HYPE, "HYPE", address(source), W, 10, 2_000_001, 8_000_000);
        rounds.addAsset(HYPE, "HYPE", address(source), W, 10, 2_000_000, 8_000_000);
        vm.prank(alice);
        quote.approve(address(rounds), type(uint256).max);
        vm.warp(10_000);
        uint64 lock = rounds.nextLock(HYPE);
        vm.warp(lock - 10);
        vm.prank(alice);
        vm.expectRevert(Rounds.CapExceeded.selector);
        rounds.bet(HYPE, lock, true, 2_000_001, "");
    }

    function test_noBetAfterEitherObservationWindowStarts() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        (uint64 cutoff, uint64 startWindow, uint64 endWindow) = rounds.roundWindows(HYPE, lock);
        assertLe(cutoff, startWindow);
        assertLe(cutoff, endWindow);
        assertEq(startWindow, lock);
        assertEq(endWindow, lock + W);

        vm.warp(lock - 1);
        assertTrue(rounds.canBet(HYPE, lock));
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");

        vm.warp(lock);
        assertFalse(rounds.canBet(HYPE, lock));
        vm.prank(bob);
        vm.expectRevert(Rounds.RoundClosed.selector);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, uint64(lock + W), false, 1_000_000, "");
        assertEq(downOf(rounds, lock, bob), 0);
        assertEq(downOf(rounds, lock + W, bob), 1_000_000);

        vm.warp(lock + W);
        assertFalse(rounds.canBet(HYPE, lock));
        uint64 later = rounds.nextLock(HYPE);
        vm.prank(bob);
        rounds.bet(HYPE, later, true, 1_000_000, "");
        assertEq(upOf(rounds, lock, bob), 0);
        assertEq(upOf(rounds, later, bob), 1_000_000);
    }

    function test_twoFullWindowsSettleUpAndIgnoreSpotLiquidity() public {
        (Rounds rounds, uint64 lock,) = _twapMarket(BASE - 80);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600);
        rounds.snapshotEnd(HYPE, lock, "");
        rounds.settle(HYPE, lock, "");
        (, , , uint256 startPrice, uint256 endPrice, , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 1);
        assertGt(endPrice, startPrice);
    }

    /// @dev Ramses in-range liquidity on 9 Dec 2026 was about 2.79e17. Selling about $10.6k of
    /// WHYPE moves that pool ~100 bps of spot. Held for 60s of a 300s window, the TWAP moves
    /// ~20 bps, inside a 50 bps band, and the other pool does not move. The round refunds.
    function test_ramsesOnlySixtySecondPushRefunds() public {
        ClTwapSource twap = new ClTwapSource();
        MockClPool ramses = new MockClPool();
        MockClPool aero = new MockClPool();
        twap.setFeed(HYPE, address(ramses), address(aero), true, 18, 6, 50, 10, 1);
        Rounds rounds = _market(address(twap));
        uint64 lock = _open(rounds);
        ramses.set(BASE, BASE + 100, uint32(lock + 600 - 60));
        aero.set(BASE, BASE, 0);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
        assertEq(ramses.liquidity(), 0);
    }

    function test_staleObserveRefunds() public {
        (Rounds rounds, uint64 lock, MockClPool aero) = _twapMarket(BASE - 80);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        aero.setRevert(true);
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
    }

    function test_thinInRangeLiquidityRefunds() public {
        ClTwapSource twap = new ClTwapSource();
        MockClPool a = new MockClPool();
        MockClPool b = new MockClPool();
        twap.setFeed(HYPE, address(a), address(b), true, 18, 6, 50, 10, 1000);
        Rounds rounds = _market(address(twap));
        uint64 lock = _open(rounds);
        a.set(BASE, BASE - 80, uint32(lock + W));
        b.set(BASE, BASE - 80, uint32(lock + W));
        a.setInRange(1);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
    }

    function test_snapshotEndIsUsedAfterObserveDies() public {
        (Rounds rounds, uint64 lock, MockClPool aero) = _twapMarket(BASE - 80);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600);
        rounds.snapshotEnd(HYPE, lock, "");
        aero.setRevert(true);
        vm.warp(lock + 600 + 1 days);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 1);
    }

    function test_midRoundSourceAndFeedChangeDoesNotAffectTheRound() public {
        MockSource good = new MockSource();
        MockSource bad = new MockSource();
        bad.set(PriceStatus.REFUND, 1, 1);
        Rounds rounds = _market(address(good));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");

        bytes32 op = keccak256(abi.encode(keccak256("setSource"), HYPE));
        uint64 ready = uint64(block.timestamp + 24 hours);
        vm.expectEmit(true, true, false, true, address(rounds));
        emit Rounds.ActionQueued(op, keccak256("setSource"), ready);
        rounds.queueSetSource(HYPE, address(bad));
        vm.warp(block.timestamp + 23 hours);
        vm.expectRevert(Rounds.Timelocked.selector);
        rounds.executeSetSource(HYPE);
        vm.warp(block.timestamp + 1 hours);
        vm.expectEmit(true, true, false, true, address(rounds));
        emit Rounds.ActionExecuted(op, keccak256("setSource"));
        rounds.executeSetSource(HYPE);

        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 1);
        (, address source, , , , , , , ) = rounds.assets(HYPE);
        assertEq(source, address(bad));
    }

    function test_capIncreaseWaitsADayAndDecreaseIsInstant() public {
        MockSource source = new MockSource();
        Rounds rounds = new Rounds(address(quote), address(new FeeReserve(address(quote), address(this))));
        rounds.addAsset(HYPE, "HYPE", address(source), W, 10, 1_000_000, 4_000_000);
        rounds.setCaps(HYPE, 1_000_000, 2_000_000);
        (, , , , , uint256 globalCap, , , ) = rounds.assets(HYPE);
        assertEq(globalCap, 2_000_000);
        rounds.queueSetCaps(HYPE, 1_000_000, 8_000_000);
        vm.warp(block.timestamp + 24 hours - 1);
        vm.expectRevert(Rounds.Timelocked.selector);
        rounds.executeSetCaps(HYPE);
        vm.warp(block.timestamp + 1);
        rounds.executeSetCaps(HYPE);
        (, , , , , uint256 raised, , , ) = rounds.assets(HYPE);
        assertEq(raised, 8_000_000);
        vm.expectRevert(Rounds.CapExceeded.selector);
        rounds.queueSetCaps(HYPE, 5_000_001, 12_000_000);
    }

    function test_signedSourceWithoutAPriceRevertsAndCanRetry() public {
        SignedPriceSource signedSource = new SignedPriceSource();
        uint256 key = 0xA11CE;
        uint256 t = block.timestamp;
        signedSource.queueSetSigner(vm.addr(key), true);
        signedSource.queueSetThreshold(1);
        vm.warp(t + 24 hours);
        signedSource.executeSetSigner(vm.addr(key));
        signedSource.executeSetThreshold();
        signedSource.queueSetEnabled(true);
        vm.warp(t + 48 hours);
        signedSource.executeSetEnabled();

        Rounds rounds = _market(address(signedSource));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600 + 2 hours);
        vm.expectRevert(Rounds.NoPrice.selector);
        rounds.settle(HYPE, lock, "");
        (, , , , , , uint8 stillOpen) = rounds.roundResult(HYPE, lock);
        assertEq(stillOpen, 0);

        bytes[] memory emptySigs = new bytes[](0);
        bytes memory early = abi.encode(uint256(50e18), uint32(lock + W), emptySigs, uint256(60e18), uint32(lock + 2 * W - 1), emptySigs);
        vm.expectRevert(Rounds.NoPrice.selector);
        rounds.settle(HYPE, lock, early);
        bytes memory data = _signed(signedSource, key, lock, 50e18, 60e18);
        rounds.settle(HYPE, lock, data);
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 1);
    }

    function test_feedChangeIsTimelocked() public {
        ClTwapSource twap = new ClTwapSource();
        MockClPool a = new MockClPool();
        MockClPool b = new MockClPool();
        MockClPool c = new MockClPool();
        twap.setFeed(HYPE, address(a), address(b), true, 18, 6, 50, 10, 1);
        bytes32 op = keccak256(abi.encode(keccak256("setFeed"), HYPE));
        vm.expectEmit(true, true, false, true, address(twap));
        emit ClTwapSource.ActionQueued(op, keccak256("setFeed"), uint64(block.timestamp + 24 hours));
        twap.queueSetFeed(HYPE, address(a), address(c), true, 18, 6, 50, 10, 1);
        vm.expectRevert(ClTwapSource.Timelocked.selector);
        twap.executeSetFeed(HYPE);
        vm.warp(block.timestamp + 24 hours);
        vm.expectEmit(true, true, false, true, address(twap));
        emit ClTwapSource.ActionExecuted(op, keccak256("setFeed"));
        twap.executeSetFeed(HYPE);
        (, address poolB, , , , , , , ) = twap.feeds(HYPE);
        assertEq(poolB, address(c));
    }

    function test_oneWeiSidesTakeAtMostTheBonusCap() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        quote.mint(address(this), 10_000_000);
        quote.approve(address(rounds), 10_000_000);
        rounds.donate(HYPE, 10_000_000);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1, "");
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        (, , , , , uint256 dustPot, uint8 dustStatus) = rounds.roundResult(HYPE, lock);
        (, , , , , , uint256 bonusLeft, , ) = rounds.assets(HYPE);
        assertEq(dustStatus, 1);
        assertEq(bonusLeft, 10_000_000);
        assertLe(dustPot, 2_000_000);
        assertEq(quote.balanceOf(rounds.reserve()), 0);

        address carol = makeAddr("carol");
        address dave = makeAddr("dave");
        quote.mint(carol, 5_000_000);
        quote.mint(dave, 5_000_000);
        vm.prank(carol);
        quote.approve(address(rounds), type(uint256).max);
        vm.prank(dave);
        quote.approve(address(rounds), type(uint256).max);
        uint64 next = rounds.nextLock(HYPE);
        vm.warp(next - 10);
        vm.prank(alice);
        rounds.bet(HYPE, next, true, 1_000_000, "");
        vm.prank(carol);
        rounds.bet(HYPE, next, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, next, false, 1_000_000, "");
        vm.prank(dave);
        rounds.bet(HYPE, next, false, 1_000_000, "");
        vm.warp(next + 600);
        rounds.settle(HYPE, next, "");
        (, , , , , , uint256 bonusAfter, , ) = rounds.assets(HYPE);
        assertEq(bonusAfter, 8_000_000);
        assertEq(quote.balanceOf(rounds.reserve()), 180_000);
    }

    function test_feeIsTheRateFromTheFirstBet() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        uint256 t = block.timestamp;
        rounds.queueSetFee(500);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(t + 24 hours);
        rounds.executeSetFee();
        assertEq(rounds.feeBps(), 500);
        vm.warp(lock + 600);
        rounds.settle(HYPE, lock, "");
        assertEq(quote.balanceOf(rounds.reserve()), 60_000);
    }

    function test_refundPaysNoFeeAndStaleRoundCanBeRefunded() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        uint64 lock = _open(rounds);
        vm.warp(lock - 10);
        vm.prank(alice);
        rounds.bet(HYPE, lock, true, 1_000_000, "");
        vm.prank(bob);
        rounds.bet(HYPE, lock, false, 1_000_000, "");
        vm.warp(lock + 600 + 24 hours - 1);
        vm.expectRevert(Rounds.TooEarly.selector);
        rounds.refundStale(HYPE, lock);
        vm.warp(lock + 600 + 24 hours);
        rounds.refundStale(HYPE, lock);
        (, , , , , , uint8 status) = rounds.roundResult(HYPE, lock);
        assertEq(status, 3);
        assertEq(quote.balanceOf(rounds.reserve()), 0);
    }

    function test_feeIsTimelockedAndCappedAtFivePercent() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        assertEq(rounds.feeBps(), 300);
        vm.expectRevert(Rounds.BadAmount.selector);
        rounds.queueSetFee(501);
        rounds.queueSetFee(500);
        vm.warp(block.timestamp + 24 hours - 1);
        vm.expectRevert(Rounds.Timelocked.selector);
        rounds.executeSetFee();
        vm.warp(block.timestamp + 1);
        rounds.executeSetFee();
        assertEq(rounds.feeBps(), 500);
    }

    function test_ownerCanCancelAndQueuedActionsExpire() public {
        MockSource source = new MockSource();
        Rounds rounds = _market(address(source));
        bytes32 op = keccak256(abi.encode(keccak256("setSource"), HYPE));
        rounds.queueSetSource(HYPE, address(source));
        rounds.cancel(op);
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(Rounds.Timelocked.selector);
        rounds.executeSetSource(HYPE);

        rounds.queueSetCaps(HYPE, 3_000_000, 9_000_000);
        vm.warp(block.timestamp + 24 hours + 7 days + 1);
        vm.expectRevert(Rounds.Timelocked.selector);
        rounds.executeSetCaps(HYPE);
    }

    function _twapMarket(int24 endTick) internal returns (Rounds rounds, uint64 lock, MockClPool aero) {
        ClTwapSource twap = new ClTwapSource();
        MockClPool ramses = new MockClPool();
        aero = new MockClPool();
        twap.setFeed(HYPE, address(ramses), address(aero), true, 18, 6, 50, 10, 1);
        rounds = _market(address(twap));
        lock = _open(rounds);
        ramses.set(BASE, endTick, uint32(lock + W));
        aero.set(BASE, endTick, uint32(lock + W));
    }

    function _signed(SignedPriceSource signedSource, uint256 key, uint64 lock, uint256 startPrice, uint256 endPrice)
        internal
        view
        returns (bytes memory)
    {
        bytes[] memory startSigs = new bytes[](1);
        bytes[] memory endSigs = new bytes[](1);
        startSigs[0] = _sign(signedSource, key, startPrice, uint32(lock + W));
        endSigs[0] = _sign(signedSource, key, endPrice, uint32(lock + 2 * W));
        return abi.encode(startPrice, uint32(lock + W), startSigs, endPrice, uint32(lock + 2 * W), endSigs);
    }

    function _sign(SignedPriceSource signedSource, uint256 key, uint256 price, uint32 stamp) internal view returns (bytes memory) {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19Ethereum Signed Message:\n32",
                keccak256(abi.encode(block.chainid, address(signedSource), HYPE, price, stamp))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function upOf(Rounds rounds, uint64 lock, address user) internal view returns (uint256) {
        return rounds.upOf(HYPE, lock, user);
    }

    function downOf(Rounds rounds, uint64 lock, address user) internal view returns (uint256) {
        return rounds.downOf(HYPE, lock, user);
    }
}
