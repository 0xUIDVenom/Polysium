// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

/// Auditor PoCs for PR #1 (AUD-2), H-01.
/// After the fix, a buy at or after endTime reverts, and the owner can close a
/// decided market early so the resolver can settle without leaving the book open.
contract AuditPoC is Test {
    QuoteToken quote;
    PolysiumExchange ex;
    address attacker = makeAddr("attacker");
    address resolver = makeAddr("resolver");
    uint256 constant UNIT = 1e6;

    function setUp() public {
        vm.warp(1_765_000_000);
        quote = new QuoteToken(false);
        ex = new PolysiumExchange(address(quote), makeAddr("fees"));
        ex.setGlobalCap(50_000 * UNIT);
        ex.setWalletCap(1_000 * UNIT);
        quote.mint(address(this), 200_000 * UNIT);
        quote.approve(address(ex), type(uint256).max);
        quote.mint(attacker, 1_000 * UNIT);
        vm.prank(attacker);
        quote.approve(address(ex), type(uint256).max);
    }

    function _binary(uint64 end) internal returns (uint256 id) {
        string[] memory names = new string[](2);
        names[0] = "Yes";
        names[1] = "No";
        id = ex.createMarket("q", "r", "c", "t", names, false, end, resolver, 0, 0, 1_000 * UNIT, 5_000 * UNIT, "src", 0);
    }

    /// H-01a: trading is closed once endTime has passed. The seed cannot be bought.
    function test_PoC_H01_lateTradingAfterEndTimeDrainsSeed() public {
        uint256 id = _binary(uint64(block.timestamp + 1 days));
        vm.warp(block.timestamp + 1 days + 10 minutes);
        uint256 start = quote.balanceOf(attacker);
        vm.prank(attacker);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.buy(id, 0, 1_000 * UNIT, 0);
        vm.prank(resolver);
        ex.settle(id, 0);
        vm.prank(attacker);
        vm.expectRevert(PolysiumExchange.NothingToRedeem.selector);
        ex.redeem(id);
        assertEq(quote.balanceOf(attacker), start);
        console2.log("attacker profit (pUSD 6dp)", uint256(0));
    }

    /// H-01b: settle is still too early before endTime. closeMarket halts trading now,
    /// so a barrier hit can be settled without a window of stale-price buys.
    function test_PoC_H01_cannotCloseDecidedMarketBeforeEnd() public {
        uint256 id = _binary(uint64(block.timestamp + 90 days));
        vm.warp(block.timestamp + 3 days);
        vm.prank(resolver);
        vm.expectRevert(PolysiumExchange.TooEarly.selector);
        ex.settle(id, 0);
        ex.closeMarket(id);
        uint256 start = quote.balanceOf(attacker);
        vm.prank(attacker);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.buy(id, 0, 1_000 * UNIT, 0);
        vm.prank(resolver);
        ex.settle(id, 0);
        vm.prank(attacker);
        vm.expectRevert(PolysiumExchange.NothingToRedeem.selector);
        ex.redeem(id);
        assertEq(quote.balanceOf(attacker), start);
        console2.log("attacker profit after barrier hit (pUSD 6dp)", uint256(0));
    }
}
