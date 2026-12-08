// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

/// @notice Owner-run mainnet deployment. The owner signs with a hardware wallet or a keystore.
/// Do not pass a raw private key. Do not run this from CI.
///
/// Collateral is configurable. The candidate, pending owner confirmation, is USDC
/// 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65 (6 decimals) on Elysium.
///
///   export CONFIRM_MAINNET=polysium-mainnet-99901
///   export QUOTE_TOKEN=0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65
///   export FEE_RECIPIENT=0x...
///   export RESOLVER=0x...          # Safe that will settle markets
///   export GLOBAL_CAP=50000000000  # optional, default 50_000e6, max 100_000e6
///   export WALLET_CAP=1000000000   # optional, default 1_000e6
///
///   forge script script/DeployMainnet.s.sol:DeployMainnet \
///     --rpc-url https://rpc.elysium.kinetiq.xyz \
///     --ledger --broadcast
///
/// Runbook: this script deploys the exchange and sets caps. The same signer then
/// creates markets with resolver = RESOLVER (the Safe). The Safe calls acceptOwnership
/// after transferOwnership(RESOLVER). Until that acceptance, the signer remains owner.
contract DeployMainnet is Script {
    uint256 constant UNIT = 1e6;
    uint256 constant DEFAULT_GLOBAL = 50_000 * UNIT;
    uint256 constant MAX_GLOBAL = 100_000 * UNIT;
    uint256 constant DEFAULT_WALLET = 1_000 * UNIT;

    function run() external {
        require(block.chainid == 99901, "mainnet chain id 99901 only");
        string memory confirm = vm.envString("CONFIRM_MAINNET");
        require(keccak256(bytes(confirm)) == keccak256("polysium-mainnet-99901"), "CONFIRM_MAINNET");
        address quoteAddr = vm.envAddress("QUOTE_TOKEN");
        address fees = vm.envAddress("FEE_RECIPIENT");
        address resolver = vm.envAddress("RESOLVER");
        require(resolver != address(0), "RESOLVER");
        uint256 cap = vm.envOr("GLOBAL_CAP", DEFAULT_GLOBAL);
        uint256 walletCap = vm.envOr("WALLET_CAP", DEFAULT_WALLET);
        require(cap > 0 && cap <= MAX_GLOBAL, "global cap");
        require(walletCap > 0 && walletCap <= 5_000 * UNIT, "wallet cap");

        vm.startBroadcast();
        PolysiumExchange ex = new PolysiumExchange(quoteAddr, fees);
        ex.setGlobalCap(cap);
        ex.setWalletCap(walletCap);
        if (resolver != msg.sender) ex.transferOwnership(resolver);
        vm.stopBroadcast();

        console2.log("exchange", address(ex));
        console2.log("quote", quoteAddr);
        console2.log("feeRecipient", fees);
        console2.log("resolver", resolver);
        console2.log("globalCap", cap);
        console2.log("walletCap", walletCap);
        console2.log("deployer", msg.sender);
    }
}
