// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

contract ReviewPoC is Test {
    QuoteToken quote;
    PolysiumExchange ex;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address sink = makeAddr("sink");
    uint256 constant U = 1e6;

    function setUp() public {
        vm.warp(1_800_000_000);
        quote = new QuoteToken(true);
        ex = new PolysiumExchange(address(quote), sink);
        ex.setGlobalCap(50_000_000 * U);
        ex.setWalletCap(0);
        address[3] memory a = [alice, bob, address(this)];
        for (uint256 i; i < 3; i++) {
            quote.mint(a[i], 1_000_000 * U);
            vm.prank(a[i]);
            quote.approve(address(ex), type(uint256).max);
        }
    }

    function _mk(uint256 n, uint16 fee) internal returns (uint256) {
        string[] memory nm = new string[](n);
        for (uint256 i; i < n; i++) nm[i] = "o";
        return ex.createMarket("q", "r", "c", "t", nm, false, uint64(block.timestamp + 7 days), address(this), fee, 0, 1_000 * U, 100_000 * U, "u", 0);
    }

    function test_PoC_buyAfterEndTime() public {
        uint256 id = _mk(2, 0);
        vm.warp(block.timestamp + 8 days);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.Closed.selector);
        ex.buy(id, 0, 500 * U, 0);
    }

    function test_PoC_fullLiquidityRemoval() public {
        uint256 id = _mk(2, 0);
        vm.prank(alice);
        ex.buy(id, 0, 200 * U, 0);
        assertGt(ex.reserves(id, 0), 0);
        uint256 sh = ex.balanceOf(ex.tokenId(id, 0), alice);
        vm.prank(alice);
        ex.sell(id, 0, sh, 0);
        ex.priceWad(id, 0);
        ex.outcomeBoard(id, alice);
    }

    function test_PoC_voidNonexistentBricksFutureMarket() public {
        vm.expectRevert(PolysiumExchange.BadStatus.selector);
        ex.voidMarket(0);
        string[] memory nm = new string[](2);
        nm[0] = "a";
        nm[1] = "b";
        uint256 id = ex.createMarket("q", "r", "c", "t", nm, false, uint64(block.timestamp + 7 days), address(this), 0, 0, 1_000 * U, 10_000 * U, "u", 0);
        assertEq(id, 0);
        vm.prank(alice);
        ex.buy(0, 0, 10 * U, 0);
    }

    function test_PoC_pauseBlocksExit() public {
        uint256 id = _mk(2, 0);
        vm.prank(alice);
        ex.split(id, 100 * U);
        ex.setPaused(true);
        vm.prank(alice);
        ex.merge(id, 100 * U);
        vm.prank(alice);
        vm.expectRevert(PolysiumExchange.PausedMarket.selector);
        ex.split(id, 10 * U);
    }

    function test_PoC_feeOnVoid() public {
        uint256 id = _mk(2, 0);
        vm.prank(alice);
        ex.split(id, 1000 * U);
        vm.warp(block.timestamp + 8 days);
        ex.voidMarket(id);
        uint256 b = quote.balanceOf(alice);
        vm.prank(alice);
        ex.redeem(id);
        assertEq(quote.balanceOf(alice) - b, 1000 * U);
    }

    function test_gas_sell8() public {
        uint256 id = _mk(8, 0);
        vm.prank(alice);
        ex.buy(id, 3, 300 * U, 0);
        uint256 sh = ex.balanceOf(ex.tokenId(id, 3), alice);
        uint256 g = gasleft();
        vm.prank(alice);
        ex.sell(id, 3, sh, 0);
        emit log_named_uint("sell n=8 gas", g - gasleft());
    }

    function testFuzz_conservation(uint256 seed, uint8 nOut, bool voided) public {
        uint256 n = bound(nOut, 2, 8);
        uint256 id = _mk(n, 0);
        address[3] memory us = [alice, bob, address(this)];
        for (uint256 i; i < 12; i++) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            address u = us[seed % 3];
            uint8 o = uint8((seed >> 8) % n);
            uint256 op = (seed >> 16) % 4;
            uint256 amt = ((seed >> 32) % 400 * U) + 1;
            vm.startPrank(u);
            if (op == 0) {
                try ex.buy(id, o, amt, 0) {} catch {}
            } else if (op == 1) {
                uint256 bal = ex.balanceOf(ex.tokenId(id, o), u);
                if (bal > 0) {
                    uint256 qty = bal / 2 + 1 > bal ? bal : bal / 2 + 1;
                    try ex.sell(id, o, qty, 0) {} catch {}
                }
            } else if (op == 2) {
                try ex.split(id, amt) {} catch {}
            } else {
                try ex.merge(id, (amt % 200 * U) + 1) {} catch {}
            }
            vm.stopPrank();
            PolysiumExchange.Summary memory s = ex.summary(id);
            for (uint8 j; j < n; j++) {
                assertEq(ex.totalSupply(ex.tokenId(id, j)) + ex.reserves(id, j), s.collateral, "supply+reserve != collateral");
            }
            assertGe(quote.balanceOf(address(ex)), s.collateral, "vault insolvent");
        }
        vm.warp(block.timestamp + 8 days);
        if (voided) ex.voidMarket(id);
        else ex.settle(id, uint8(seed % n));
        for (uint256 k; k < 3; k++) {
            vm.prank(us[k]);
            try ex.redeem(id) {} catch {}
        }
        ex.redeemLiquidity(id, ex.lpBalance(id, address(this)));
        assertLe(quote.balanceOf(address(ex)), 1_000 * n, "dust too large");
    }
}
