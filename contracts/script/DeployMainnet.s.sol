// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

interface IQuoteMeta {
    function decimals() external view returns (uint8);
}

/// @notice Owner-run Elysium mainnet deploy. No private key is read.
/// The owner signs with a Ledger (`--ledger`) or an interactive prompt (`--interactive`).
///
/// Test-phase defaults: $2,000 global, $200 per market (passed to createMarket), $100 per wallet.
/// Raise them only after the public-launch checklist in docs/DEPLOY-MAINNET.md.
contract DeployMainnet is Script {
    uint256 constant UNIT = 1e6;
    address constant DEFAULT_QUOTE = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    uint256 constant DEFAULT_GLOBAL = 2_000 * UNIT;
    uint256 constant DEFAULT_WALLET = 100 * UNIT;
    uint256 constant MAX_GLOBAL = 100_000 * UNIT;

    function run() external {
        require(block.chainid == 99901, "mainnet chain id 99901 only");
        string memory confirm = vm.envString("CONFIRM_MAINNET");
        require(keccak256(bytes(confirm)) == keccak256("polysium-mainnet-99901"), "CONFIRM_MAINNET");

        address quoteAddr = vm.envOr("QUOTE_TOKEN", DEFAULT_QUOTE);
        require(IQuoteMeta(quoteAddr).decimals() == 6, "quote must have 6 decimals");

        address fees = vm.envOr("FEE_RECIPIENT", msg.sender);
        address resolver = vm.envOr("RESOLVER", msg.sender);
        address nextOwner = vm.envOr("OWNER", msg.sender);
        require(fees != address(0) && resolver != address(0) && nextOwner != address(0), "zero address");

        uint256 cap = vm.envOr("GLOBAL_CAP", DEFAULT_GLOBAL);
        uint256 walletCap = vm.envOr("WALLET_CAP", DEFAULT_WALLET);
        require(cap > 0 && cap <= MAX_GLOBAL, "global cap");
        require(walletCap > 0 && walletCap <= 5_000 * UNIT, "wallet cap");

        vm.startBroadcast();
        PolysiumExchange ex = new PolysiumExchange(quoteAddr, fees);
        ex.setGlobalCap(cap);
        ex.setWalletCap(walletCap);
        if (nextOwner != msg.sender) ex.transferOwnership(nextOwner);
        vm.stopBroadcast();

        console2.log("exchange", address(ex));
        console2.log("quote", quoteAddr);
        console2.log("feeRecipient", fees);
        console2.log("resolver", resolver);
        console2.log("owner", nextOwner);
        console2.log("globalCap", cap);
        console2.log("walletCap", walletCap);
        console2.log("deployer", msg.sender);
        console2.log("deployBlock", vm.getBlockNumber());

        if (vm.envOr("WRITE_DEPLOYMENT", false)) {
            string memory json = "deployment";
            vm.serializeUint(json, "chainId", block.chainid);
            vm.serializeAddress(json, "exchange", address(ex));
            vm.serializeAddress(json, "quote", quoteAddr);
            vm.serializeAddress(json, "feeRecipient", fees);
            vm.serializeAddress(json, "resolver", resolver);
            vm.serializeAddress(json, "owner", nextOwner);
            vm.serializeUint(json, "globalCap", cap);
            vm.serializeUint(json, "walletCap", walletCap);
            string memory out = vm.serializeUint(json, "deployBlock", vm.getBlockNumber());
            vm.writeJson(out, "../public/deployments/99901.json");
            vm.writeJson(out, "../deployments/99901.json");
            console2.log("wrote public/deployments/99901.json");
        }
    }
}
