// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

contract PolysiumExchangeTest is Test {
    QuoteToken quote;
    PolysiumExchange ex;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address feeSink = makeAddr("fees");
    uint256 constant UNIT = 1e6;

    function setUp() public {
        quote = new QuoteToken(true);
        ex = new PolysiumExchange(address(quote), feeSink);
        ex.setGlobalCap(50_000_000 * UNIT);
        quote.mint(alice, 1_000_000 * UNIT);
        quote.mint(bob, 1_000_000 * UNIT);
        quote.mint(address(this), 1_000_000 * UNIT);
        quote.approve(address(ex), type(uint256).max);
        vm.prank(alice);
        quote.approve(address(ex), type(uint256).max);
        vm.prank(bob);
        quote.approve(address(ex), type(uint256).max);
    }

    function _names(uint256 n) internal pure returns (string[] memory names) {
        names = new string[](n);
        names[0] = "Yes";
        names[1] = "No";
        if (n > 2) names[2] = "Other";
        if (n > 3) names[3] = "Fourth";
    }

    function _create(uint256 n, bool scalar, uint16 feeBps, uint16 deployerBps) internal returns (uint256 id) {
        id = ex.createMarket(
            "Will the print clear the line?",
            "Yes if the published reference is at or above the line.",
            "crypto",
            "Price",
            _names(n),
            scalar,
            uint64(block.timestamp + 7 days),
            address(this),
            feeBps,
            deployerBps,
            10_000 * UNIT,
            1_000_000 * UNIT,
            "https://polysium.app/resolution/print",
            0
        );
    }

    function _sumPrices(uint256 id) internal view returns (uint256 sum) {
        uint8 n = ex.summary(id).outcomeCount;
        for (uint8 i = 0; i < n; i++) {
            uint256 p = ex.priceWad(id, i);
            assertGt(p, 0);
            assertLt(p, 1e18);
            sum += p;
        }
    }

    function test_seedPricesAreEvenAndSumToOne() public {
        uint256 id = _create(2, false, 0, 0);
        assertEq(ex.priceWad(id, 0), ex.priceWad(id, 1));
        uint256 sum = _sumPrices(id);
        assertLe(sum, 1e18);
        assertGe(sum, 1e18 - 4);

        uint256 multi = _create(4, false, 0, 0);
        sum = _sumPrices(multi);
        assertLe(sum, 1e18);
        assertGe(sum, 1e18 - 8);
        assertApproxEqAbs(ex.priceWad(multi, 0), 0.25e18, 1e12);
    }

    function test_buyMovesPriceAndChargesNoFee() public {
        uint256 id = _create(2, false, 0, 0);
        uint256 before = ex.priceWad(id, 0);
        uint256 sinkBefore = quote.balanceOf(feeSink);
        vm.prank(alice);
        ex.buy(id, 0, 500 * UNIT, 0);
        assertGt(ex.priceWad(id, 0), before);
        assertLt(ex.priceWad(id, 1), 0.5e18);
        uint256 sum = _sumPrices(id);
        assertLe(sum, 1e18);
        assertGe(sum, 1e18 - 4);
        assertEq(quote.balanceOf(feeSink), sinkBefore);
        assertGt(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
        assertEq(ex.volume(id), 500 * UNIT);
    }

    function test_sellChargesFeeAndRoundTripLosesOnlyFeeAndSlippage() public {
        uint256 id = _create(2, false, 0, 5_000);
        uint256 spent = 1_000 * UNIT;
        vm.prank(alice);
        ex.buy(id, 0, spent, 0);
        uint256 shares = ex.balanceOf(ex.tokenId(id, 0), alice);
        uint256 cashBefore = quote.balanceOf(alice);
        uint256 sinkBefore = quote.balanceOf(feeSink);
        uint256 creatorBefore = quote.balanceOf(address(this));

        vm.prank(alice);
        ex.sell(id, 0, shares, 0);

        uint256 received = quote.balanceOf(alice) - cashBefore;
        assertLt(received, spent);
        assertGt(received, spent - 80 * UNIT);
        assertEq(quote.balanceOf(feeSink), sinkBefore);
        assertEq(quote.balanceOf(address(this)), creatorBefore);
        assertEq(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
    }

    function test_splitAndMergeAreExact() public {
        uint256 id = _create(3, false, 0, 0);
        uint256 before = quote.balanceOf(alice);
        vm.startPrank(alice);
        ex.split(id, 250 * UNIT);
        assertEq(ex.balanceOf(ex.tokenId(id, 0), alice), 250 * UNIT);
        assertEq(ex.balanceOf(ex.tokenId(id, 1), alice), 250 * UNIT);
        assertEq(ex.balanceOf(ex.tokenId(id, 2), alice), 250 * UNIT);
        ex.merge(id, 250 * UNIT);
        vm.stopPrank();
        assertEq(quote.balanceOf(alice), before);
        assertEq(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
    }

    function test_questionSettlementPaysWinnerOnlyAndStaysSolvent() public {
        uint256 id = _create(3, false, 0, 0);
        vm.prank(alice);
        ex.buy(id, 0, 2_000 * UNIT, 0);
        vm.prank(bob);
        ex.buy(id, 1, 1_500 * UNIT, 0);
        vm.prank(alice);
        ex.buy(id, 2, 400 * UNIT, 0);

        uint256 aliceShares = ex.balanceOf(ex.tokenId(id, 0), alice);
        vm.warp(block.timestamp + 8 days);
        ex.settle(id, 0);

        uint256 aliceBefore = quote.balanceOf(alice);
        uint256 bobBefore = quote.balanceOf(bob);
        vm.prank(alice);
        ex.redeem(id);
        vm.prank(bob);
        vm.expectRevert(PolysiumExchange.NothingToRedeem.selector);
        ex.redeem(id);
        uint256 aliceNet = quote.balanceOf(alice) - aliceBefore;
        assertGt(aliceNet, 0);
        assertEq(quote.balanceOf(bob), bobBefore);
        assertLe(aliceNet, aliceShares);

        uint256 lp = ex.lpBalance(id, address(this));
        ex.redeemLiquidity(id, lp);
        assertLt(quote.balanceOf(address(ex)), 1_000);
        assertEq(quote.balanceOf(feeSink), 0);
    }

    function test_scalarPaysFractionAndComplement() public {
        uint256 id = _create(2, true, 0, 0);
        vm.prank(alice);
        ex.split(id, 1_000 * UNIT);
        vm.warp(block.timestamp + 8 days);
        ex.settleScalar(id, 660_000);

        uint256 before = quote.balanceOf(alice);
        vm.prank(alice);
        ex.redeem(id);
        assertEq(quote.balanceOf(alice) - before, 1_000 * UNIT);
        ex.redeemLiquidity(id, ex.lpBalance(id, address(this)));
        assertLt(quote.balanceOf(address(ex)), 10);
    }

    function test_voidRefundsCompleteSet() public {
        uint256 id = _create(2, false, 0, 0);
        vm.prank(alice);
        ex.split(id, 800 * UNIT);
        uint256 before = quote.balanceOf(alice);
        vm.warp(block.timestamp + 8 days);
        ex.voidMarket(id);
        vm.prank(alice);
        ex.redeem(id);
        assertEq(quote.balanceOf(alice) - before, 800 * UNIT);
    }

    function test_onlyResolverSettlesAndNotBeforeEnd() public {
        uint256 id = _create(2, false, 0, 0);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.NotResolver.selector);
        ex.settle(id, 0);
        vm.expectRevert(PolysiumExchange.TooEarly.selector);
        ex.settle(id, 0);
        vm.warp(block.timestamp + 8 days);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.settleScalar(id, 500_000);
        ex.settle(id, 1);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.buy(id, 0, 10 * UNIT, 0);
    }

    function test_slippageAndPause() public {
        uint256 id = _create(2, false, 0, 0);
        vm.expectRevert(PolysiumExchange.Slippage.selector);
        ex.buy(id, 0, 100 * UNIT, type(uint256).max);
        ex.setPaused(true);
        vm.expectRevert(PolysiumExchange.PausedMarket.selector);
        ex.buy(id, 0, 100 * UNIT, 0);
    }

    function test_outcomeTransfer() public {
        uint256 id = _create(2, false, 0, 0);
        vm.prank(alice);
        ex.buy(id, 0, 100 * UNIT, 0);
        uint256 tid = ex.tokenId(id, 0);
        uint256 bal = ex.balanceOf(tid, alice);
        vm.prank(alice);
        ex.safeTransferFrom(alice, bob, tid, bal, "");
        assertEq(ex.balanceOf(tid, bob), bal);
        assertEq(ex.balanceOf(tid, alice), 0);
    }

    function test_quoteMatchesTradeAndReservesStayDeep() public {
        uint256 id = _create(4, false, 0, 0);
        uint256 investment = 750 * UNIT;
        uint256 quoted = ex.quoteBuy(id, 2, investment);
        vm.prank(bob);
        ex.buy(id, 2, investment, quoted);
        assertEq(ex.balanceOf(ex.tokenId(id, 2), bob), quoted);
        (uint256 proceeds, uint256 fee, uint256 net) = ex.quoteSell(id, 2, quoted / 2);
        assertEq(proceeds, net + fee);
        vm.prank(bob);
        ex.sell(id, 2, quoted / 2, net);
        for (uint8 i = 0; i < 4; i++) {
            assertGe(ex.reserves(id, i), ex.MIN_RESERVE());
        }
    }

    function test_dripCooldown() public {
        vm.warp(1 days);
        uint256 before = quote.balanceOf(alice);
        vm.prank(alice);
        quote.drip();
        assertEq(quote.balanceOf(alice) - before, quote.DRIP());
        vm.prank(alice);
        (bool ok,) = address(quote).call(abi.encodeWithSignature("drip()"));
        assertFalse(ok);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(alice);
        quote.drip();
        assertEq(quote.balanceOf(alice) - before, quote.DRIP() * 2);
    }

    function test_capsPauseFeeAndResolutionSource() public {
        uint256 id = _create(2, false, 0, 0);
        assertEq(ex.summary(id).resolutionSource, "https://polysium.app/resolution/print");
        assertEq(ex.summary(id).feeBps, 0);
        ex.setMarketCap(id, 10_100 * UNIT);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.CapExceeded.selector);
        ex.buy(id, 0, 200 * UNIT, 0);
        vm.prank(alice);
        ex.buy(id, 0, 50 * UNIT, 0);
        uint256 sink = quote.balanceOf(feeSink);
        uint256 shares = ex.balanceOf(ex.tokenId(id, 0), alice);
        vm.prank(alice);
        ex.sell(id, 0, shares, 0);
        assertEq(quote.balanceOf(feeSink), sink);

        ex.setPaused(true);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.PausedMarket.selector);
        ex.buy(id, 0, 10 * UNIT, 0);

        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.NotOwner.selector);
        ex.createMarket("x", "y", "crypto", "t", _names(2), false, uint64(block.timestamp + 3 days), alice, 0, 0, 1000 * UNIT, 10_000 * UNIT, "https://example.test", 0);
    }

    function test_tradeStopsAtEndTime_mergeAndRedeemStay() public {
        uint256 start = block.timestamp;
        uint256 id = _create(2, false, 0, 0);
        uint256 end = start + 7 days;
        vm.warp(end - 1);
        vm.prank(alice);
        ex.buy(id, 0, 100 * UNIT, 0);
        vm.prank(alice);
        ex.split(id, 50 * UNIT);
        vm.warp(end);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.buy(id, 0, 10 * UNIT, 0);
        uint256 yesShares = ex.balanceOf(ex.tokenId(id, 0), alice);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.sell(id, 0, yesShares, 0);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.split(id, 10 * UNIT);
        vm.prank(alice);
        ex.merge(id, 50 * UNIT);
        ex.settle(id, 0);
        vm.prank(alice);
        ex.redeem(id);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.NothingToRedeem.selector);
        ex.redeem(id);
    }

    function test_settleAndVoidAreExclusive() public {
        uint256 id = _create(2, false, 0, 0);
        vm.warp(block.timestamp + 8 days);
        ex.settle(id, 1);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.settle(id, 0);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.voidMarket(id);

        uint256 id2 = _create(2, false, 0, 0);
        vm.warp(block.timestamp + 8 days);
        ex.voidMarket(id2);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.settle(id2, 0);
    }

    function test_voidBeforeCloseOnlyIfSeedOnly_andOwnerCannotVoid() public {
        uint256 id = _create(2, false, 0, 0);
        address resolver = makeAddr("resolver");
        ex.setResolver(id, resolver);
        vm.prank(alice);
        ex.buy(id, 0, 20 * UNIT, 0);
        vm.expectRevert(PolysiumExchange.NotResolver.selector);
        ex.voidMarket(id);
        vm.prank(resolver);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.voidMarket(id);
        vm.warp(block.timestamp + 8 days);
        vm.prank(resolver);
        ex.voidMarket(id);
        uint256 shares = ex.balanceOf(ex.tokenId(id, 0), alice);
        uint256 before = quote.balanceOf(alice);
        uint256 sink = quote.balanceOf(feeSink);
        vm.prank(alice);
        ex.redeem(id);
        assertEq(quote.balanceOf(alice) - before, shares / 2);
        assertEq(quote.balanceOf(feeSink), sink);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.NothingToRedeem.selector);
        ex.redeem(id);
    }

    function test_redeemOnOpenReverts_andPauseAllowsMergeAndSell() public {
        uint256 id = _create(2, false, 0, 0);
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.redeem(id);
        vm.prank(alice);
        ex.split(id, 100 * UNIT);
        vm.prank(alice);
        ex.buy(id, 1, 30 * UNIT, 0);
        ex.setPaused(true);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.PausedMarket.selector);
        ex.buy(id, 0, 10 * UNIT, 0);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.PausedMarket.selector);
        ex.split(id, 10 * UNIT);
        vm.prank(alice);
        ex.merge(id, 100 * UNIT);
        uint256 noShares = ex.balanceOf(ex.tokenId(id, 1), alice);
        vm.prank(alice);
        ex.sell(id, 1, noShares, 0);
    }

    function test_closeMarketThenSettle() public {
        uint256 id = _create(2, false, 0, 0);
        ex.closeMarket(id);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.buy(id, 0, 10 * UNIT, 0);
        ex.settle(id, 0);
    }

    function test_resolverCanCloseMarket() public {
        uint256 id = _create(2, false, 0, 0);
        address resolver = makeAddr("closer");
        ex.setResolver(id, resolver);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.NotResolver.selector);
        ex.closeMarket(id);
        vm.prank(resolver);
        ex.closeMarket(id);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.buy(id, 0, 10 * UNIT, 0);
        vm.prank(resolver);
        ex.settle(id, 0);
    }

    function test_openingPriceIsSetBeforeAnyTrade() public {
        uint256 skewed = ex.createMarket(
            "Will the print clear the line?",
            "Yes if the published reference is at or above the line.",
            "crypto",
            "Price",
            _names(2),
            false,
            uint64(block.timestamp + 7 days),
            address(this),
            0,
            0,
            10_000 * UNIT,
            1_000_000 * UNIT,
            "https://polysium.app/resolution/print",
            0.7e18
        );
        uint256 openYes = ex.priceWad(skewed, 0);
        uint256 openNo = ex.priceWad(skewed, 1);
        assertApproxEqAbs(openYes, 0.7e18, 1e12);
        assertApproxEqAbs(openNo, 0.3e18, 1e12);
        assertGt(openYes, 0.5e18);
        assertLt(openNo, 0.5e18);
        assertEq(ex.volume(skewed), 0);
        assertEq(ex.totalSupply(ex.tokenId(skewed, 0)) + ex.reserves(skewed, 0), 10_000 * UNIT);
        assertEq(ex.totalSupply(ex.tokenId(skewed, 1)) + ex.reserves(skewed, 1), 10_000 * UNIT);
        assertGt(ex.balanceOf(ex.tokenId(skewed, 0), address(this)), 0);

        uint256 flat = _create(2, false, 0, 0);
        assertEq(ex.priceWad(flat, 0), ex.priceWad(flat, 1));
        uint256 cheapAtFifty = ex.quoteBuy(flat, 0, 100 * UNIT);
        uint256 atOpen = ex.quoteBuy(skewed, 0, 100 * UNIT);
        assertLt(atOpen, cheapAtFifty);

        vm.prank(alice);
        ex.buy(skewed, 0, 100 * UNIT, 0);
        assertGt(ex.priceWad(skewed, 0), openYes);

        vm.warp(block.timestamp + 8 days);
        ex.settle(skewed, 0);
        vm.prank(alice);
        ex.redeem(skewed);
        ex.redeem(skewed);
        ex.redeemLiquidity(skewed, ex.lpBalance(skewed, address(this)));
        assertEq(quote.balanceOf(address(ex)), 10_000 * UNIT);
    }

    function test_openingPriceOutOfRangeReverts() public {
        vm.expectRevert(PolysiumExchange.BadPrice.selector);
        ex.createMarket(
            "q",
            "r",
            "crypto",
            "t",
            _names(2),
            false,
            uint64(block.timestamp + 7 days),
            address(this),
            0,
            0,
            10_000 * UNIT,
            1_000_000 * UNIT,
            "https://example.test",
            0.005e18
        );
        vm.expectRevert(PolysiumExchange.BadPrice.selector);
        ex.createMarket(
            "q",
            "r",
            "crypto",
            "t",
            _names(8),
            false,
            uint64(block.timestamp + 7 days),
            address(this),
            0,
            0,
            10_000 * UNIT,
            1_000_000 * UNIT,
            "https://example.test",
            0.99e18
        );
    }

    function test_nonzeroFeeRejected() public {
        vm.expectRevert(PolysiumExchange.FeeTooHigh.selector);
        _create(2, false, 1, 0);
    }

    function test_minOrderIsOneQuoteOnBuyAndSplit() public {
        uint256 id = _create(2, false, 0, 0);
        vm.startPrank(alice);
        vm.expectRevert(PolysiumExchange.OrderTooSmall.selector);
        ex.buy(id, 0, UNIT - 1, 0);
        vm.expectRevert(PolysiumExchange.OrderTooSmall.selector);
        ex.split(id, UNIT - 1);
        ex.buy(id, 0, UNIT, 0);
        ex.split(id, UNIT);
        vm.stopPrank();
        assertGt(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
    }

    function test_buyRevertsWhenPostTradePriceLeavesTheBand() public {
        uint256 id = _create(2, false, 0, 0);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.BadPrice.selector);
        ex.buy(id, 0, 100_000 * UNIT, 0);
        assertEq(ex.priceWad(id, 0), ex.priceWad(id, 1));
    }

    function test_sellRevertsWhenPostTradePriceLeavesTheBand() public {
        uint256 id = _create(2, false, 0, 0);
        vm.startPrank(alice);
        ex.split(id, 1_000 * UNIT);
        uint256 size = 20_000 * UNIT;
        for (uint256 i; i < 80; i++) {
            try ex.buy(id, 1, size, 0) {} catch {
                if (size <= UNIT) break;
                size = size / 2 < UNIT ? UNIT : size / 2;
            }
        }
        vm.expectRevert(PolysiumExchange.BadPrice.selector);
        ex.buy(id, 1, UNIT, 0);
        vm.expectRevert(PolysiumExchange.BadPrice.selector);
        ex.sell(id, 0, UNIT, 0);
        vm.stopPrank();
    }

    function test_seedOf40UsdcOpensAndWalletCapDoesNotBlockIt() public {
        ex.setWalletCap(10 * UNIT);
        uint256 id = ex.createMarket(
            "Will HYPE be at or above $60 at 16:00 UTC on Dec 22, 2026?",
            "YES if the Coinbase print is at or above $60.",
            "crypto",
            "HYPE",
            _names(2),
            false,
            uint64(block.timestamp + 7 days),
            address(this),
            0,
            0,
            40 * UNIT,
            400 * UNIT,
            "https://www.coinbase.com/advanced-trade/spot/HYPE-USD",
            460000000000000000
        );
        assertGt(ex.priceWad(id, 0), 0);
        assertEq(quote.balanceOf(address(ex)), 40 * UNIT);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.CapExceeded.selector);
        ex.buy(id, 0, 11 * UNIT, 0);
        vm.expectRevert(PolysiumExchange.SeedTooSmall.selector);
        ex.createMarket(
            "x",
            "y",
            "crypto",
            "t",
            _names(2),
            false,
            uint64(block.timestamp + 3 days),
            address(this),
            0,
            0,
            39 * UNIT,
            400 * UNIT,
            "https://example.test",
            0
        );
    }

    function test_quoteMustUseSixDecimals() public {
        BadDecimals bad = new BadDecimals();
        vm.expectRevert(PolysiumExchange.BadQuote.selector);
        new PolysiumExchange(address(bad), feeSink);
    }
}

contract BadDecimals {
    function decimals() external pure returns (uint8) {
        return 18;
    }

    function transfer(address, uint256) external pure returns (bool) {
        return true;
    }

    function transferFrom(address, address, uint256) external pure returns (bool) {
        return true;
    }

    function balanceOf(address) external pure returns (uint256) {
        return 0;
    }
}
