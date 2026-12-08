// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {CreateMainnetMarkets} from "../script/CreateMainnetMarkets.s.sol";

contract CreateMainnetMarketsTest is Test {
    function setUp() public {
        vm.chainId(99901);
        vm.setEnv("MARKETS", "");
        vm.setEnv("TIER", "");
        vm.setEnv("INCLUDE_UPDOWN", "false");
        vm.setEnv("MARKETS_FILE", "");
    }

    function test_refusesWhenNoFilter() public {
        CreateMainnetMarkets script = new CreateMainnetMarkets();
        vm.expectRevert(bytes("Set MARKETS=id1,id2 or TIER=0. Refusing to create every market."));
        script.selectedIds();
    }

    function test_tier0IsTheFourHypeMarkets() public {
        vm.setEnv("TIER", "0");
        string[] memory ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 4);
        assertEq(ids[0], "hype-ge-56-dec15");
        assertEq(ids[1], "hype-ge-64-dec15");
        assertEq(ids[2], "hype-ge-60-dec22");
        assertEq(ids[3], "hype-ge-58-dec31");
    }

    function test_marketsFilterAndTierIntersect() public {
        vm.setEnv("TIER", "1");
        vm.setEnv("MARKETS", "hype-ge-60-dec22,btc-ge-47000-dec15");
        string[] memory ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 1);
        assertEq(ids[0], "btc-ge-47000-dec15");
    }

    function test_updownStaysOutUnlessAsked() public {
        vm.setEnv("MARKETS", "hype-up-5m,hype-ge-60-dec22");
        string[] memory ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 1);
        assertEq(ids[0], "hype-ge-60-dec22");

        vm.setEnv("INCLUDE_UPDOWN", "true");
        ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 2);
        assertEq(ids[1], "hype-up-5m");
    }

    function test_testnetFileIsSelectedOn99801() public {
        vm.chainId(99801);
        vm.setEnv("TIER", "0");
        string[] memory ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 4);
        assertEq(ids[2], "hype-ge-60-dec22");
    }

    function test_runRefusesBeforeAnyQuoteCall() public {
        vm.setEnv("CONFIRM_MAINNET", "polysium-mainnet-99901");
        CreateMainnetMarkets script = new CreateMainnetMarkets();
        vm.expectRevert(bytes("Set MARKETS=id1,id2 or TIER=0. Refusing to create every market."));
        script.run();
    }
}
