// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {CreateMainnetMarkets} from "../script/CreateMainnetMarkets.s.sol";
import {DeployMainnet} from "../script/DeployMainnet.s.sol";

/// One test on purpose. Forge runs tests in parallel and `vm.setEnv` is process-global,
/// so separate tests overwrite each other's OWNER / TIER / caps. "-" means unset:
/// `vm.setEnv(key, "")` does not clear a value that was set earlier.
contract CreateMainnetMarketsTest is Test {
    string constant SAFE = "0x0000000000000000000000000000000000000A11";

    function setUp() public {
        vm.chainId(99901);
    }

    function test_filtersAndMainnetGates() public {
        _blank();
        CreateMainnetMarkets script = new CreateMainnetMarkets();
        vm.expectRevert(bytes("Set MARKETS=id1,id2 or TIER=0. Refusing to create every market."));
        script.selectedIds();

        _blank();
        vm.setEnv("TIER", "0");
        string[] memory ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 4);
        assertEq(ids[0], "hype-ge-56-dec15");
        assertEq(ids[1], "hype-ge-64-dec15");
        assertEq(ids[2], "hype-ge-60-dec22");
        assertEq(ids[3], "hype-ge-58-dec31");

        _blank();
        vm.setEnv("TIER", "1");
        vm.setEnv("MARKETS", "hype-ge-60-dec22,btc-ge-47000-dec15");
        ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 1);
        assertEq(ids[0], "btc-ge-47000-dec15");

        _blank();
        vm.setEnv("MARKETS", "hype-up-5m,hype-ge-60-dec22");
        ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 1);
        assertEq(ids[0], "hype-ge-60-dec22");
        vm.setEnv("INCLUDE_UPDOWN", "true");
        ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 2);
        assertEq(ids[1], "hype-up-5m");

        _blank();
        vm.chainId(99801);
        vm.setEnv("TIER", "0");
        ids = new CreateMainnetMarkets().selectedIds();
        assertEq(ids.length, 4);
        assertEq(ids[2], "hype-ge-60-dec22");

        vm.chainId(99901);
        _readyMainnet();
        vm.setEnv("TIER", "-");
        vm.setEnv("MARKETS", "-");
        CreateMainnetMarkets markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("Set MARKETS=id1,id2 or TIER=0. Refusing to create every market."));
        markets.run();

        _readyMainnet();
        vm.setEnv("OWNER", "-");
        markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("OWNER is required on mainnet"));
        markets.run();
        DeployMainnet deploy = new DeployMainnet();
        vm.expectRevert(bytes("OWNER is required on mainnet"));
        deploy.run();

        _readyMainnet();
        vm.setEnv("RESOLVER", "-");
        markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("RESOLVER is required on mainnet"));
        markets.run();
        deploy = new DeployMainnet();
        vm.expectRevert(bytes("RESOLVER is required on mainnet"));
        deploy.run();

        _readyMainnet();
        vm.setEnv("SEED", "-");
        markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("SEED is required on mainnet"));
        markets.run();

        _readyMainnet();
        vm.setEnv("MARKET_CAP", "-");
        markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("MARKET_CAP is required on mainnet"));
        markets.run();

        _readyMainnet();
        vm.setEnv("WALLET_CAP", "-");
        markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("WALLET_CAP is required on mainnet"));
        markets.run();
        deploy = new DeployMainnet();
        vm.expectRevert(bytes("WALLET_CAP is required on mainnet"));
        deploy.run();

        _readyMainnet();
        vm.setEnv("GLOBAL_CAP", "-");
        markets = new CreateMainnetMarkets();
        vm.expectRevert(bytes("GLOBAL_CAP is required on mainnet"));
        markets.run();
        deploy = new DeployMainnet();
        vm.expectRevert(bytes("GLOBAL_CAP is required on mainnet"));
        deploy.run();
    }

    /// @dev "-" is unset. Called from the test body: setEnv in setUp does not survive into the test.
    function _blank() internal {
        vm.setEnv("MARKETS", "-");
        vm.setEnv("TIER", "-");
        vm.setEnv("INCLUDE_UPDOWN", "false");
        vm.setEnv("MARKETS_FILE", "-");
        vm.setEnv("OWNER", "-");
        vm.setEnv("RESOLVER", "-");
        vm.setEnv("FEE_RECIPIENT", "-");
        vm.setEnv("SEED", "-");
        vm.setEnv("MARKET_CAP", "-");
        vm.setEnv("WALLET_CAP", "-");
        vm.setEnv("GLOBAL_CAP", "-");
        vm.setEnv("CONFIRM_MAINNET", "-");
        vm.setEnv("CONFIRM_TESTNET", "-");
        vm.setEnv("QUOTE_TOKEN", "-");
        vm.setEnv("EXCHANGE", "-");
    }

    function _readyMainnet() internal {
        _blank();
        vm.chainId(99901);
        vm.setEnv("CONFIRM_MAINNET", "polysium-mainnet-99901");
        vm.setEnv("OWNER", SAFE);
        vm.setEnv("RESOLVER", SAFE);
        vm.setEnv("SEED", "750000000");
        vm.setEnv("MARKET_CAP", "5000000000");
        vm.setEnv("WALLET_CAP", "1000000000");
        vm.setEnv("GLOBAL_CAP", "50000000000");
        vm.setEnv("TIER", "0");
        vm.setEnv("MARKETS", "-");
        vm.setEnv("INCLUDE_UPDOWN", "false");
        vm.setEnv("MARKETS_FILE", "-");
    }
}
