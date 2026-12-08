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
/// On chain 99901, OWNER, RESOLVER, GLOBAL_CAP, and WALLET_CAP are required.
/// They are never filled in from the signer. FEE_RECIPIENT defaults to OWNER.
contract DeployMainnet is Script {
    uint256 constant UNIT = 1e6;
    address constant DEFAULT_QUOTE = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    uint256 constant MAX_GLOBAL = 100_000 * UNIT;

    function run() external {
        require(block.chainid == 99901, "mainnet chain id 99901 only");
        string memory confirm = vm.envString("CONFIRM_MAINNET");
        require(keccak256(bytes(confirm)) == keccak256("polysium-mainnet-99901"), "CONFIRM_MAINNET");

        address nextOwner = _requireAddress("OWNER");
        address resolver = _requireAddress("RESOLVER");
        address fees = _optionalAddress("FEE_RECIPIENT", nextOwner);
        uint256 cap = _requireUint("GLOBAL_CAP");
        uint256 walletCap = _requireUint("WALLET_CAP");
        require(cap > 0 && cap <= MAX_GLOBAL, "global cap");
        require(walletCap > 0 && walletCap <= 5_000 * UNIT, "wallet cap");

        address quoteAddr = vm.envOr("QUOTE_TOKEN", DEFAULT_QUOTE);
        require(IQuoteMeta(quoteAddr).decimals() == 6, "quote must have 6 decimals");

        vm.startBroadcast();
        PolysiumExchange ex = new PolysiumExchange(quoteAddr, fees);
        ex.setGlobalCap(cap);
        ex.setWalletCap(walletCap);
        ex.transferOwnership(nextOwner);
        if (nextOwner == msg.sender) ex.acceptOwnership();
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

    /// @dev "-" is the test sentinel for an unset variable. A missing variable is also unset.
    function _raw(string memory key) internal view returns (string memory) {
        if (!vm.envExists(key)) return "";
        string memory value = vm.envString(key);
        if (keccak256(bytes(value)) == keccak256("-")) return "";
        return value;
    }

    function _requireAddress(string memory key) internal view returns (address) {
        string memory raw = _raw(key);
        require(bytes(raw).length != 0, string.concat(key, " is required on mainnet"));
        address parsed = vm.parseAddress(raw);
        require(parsed != address(0), string.concat(key, " is required on mainnet"));
        return parsed;
    }

    function _optionalAddress(string memory key, address fallbackAddr) internal view returns (address) {
        string memory raw = _raw(key);
        if (bytes(raw).length == 0) return fallbackAddr;
        address parsed = vm.parseAddress(raw);
        require(parsed != address(0), string.concat(key, " is required on mainnet"));
        return parsed;
    }

    function _requireUint(string memory key) internal view returns (uint256) {
        string memory raw = _raw(key);
        require(bytes(raw).length != 0, string.concat(key, " is required on mainnet"));
        return vm.parseUint(raw);
    }
}
