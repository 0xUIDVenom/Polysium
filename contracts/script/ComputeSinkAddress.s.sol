// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {VaultFeeSink} from "../src/VaultFeeSink.sol";

/// @notice Print the CREATE2 address of VaultFeeSink. Read-only. Never broadcasts.
///
/// Compile and run ONLY with the frozen profile:
///
///   cd contracts
///   FOUNDRY_PROFILE=sink forge script script/ComputeSinkAddress.s.sol \
///     --rpc-url https://rpc.elysium.kinetiq.xyz
///
/// Factory: Arachnid deterministic deployer, verified on Elysium mainnet.
/// Runtime is 69 bytes and CREATE2s calldata[32:] with salt = calldata[0:32].
///   address = keccak256(0xff ++ factory ++ salt ++ keccak256(initCode))[12:]
///
/// Salt is keccak256("PolysiumVaultFeeSink.v1").
/// Init code is the profile-sink creation bytecode plus abi.encode(SETTER).
/// SETTER is fixed: 0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd
///
/// Deploy, from the contracts directory, after the same profile build. Do not
/// broadcast until the owner is ready. This script does not broadcast.
///
///   BYTECODE=$(FOUNDRY_PROFILE=sink forge inspect VaultFeeSink bytecode)
///   ARGS=$(cast abi-encode "constructor(address)" 0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd)
///   INIT=${BYTECODE}${ARGS:2}
///   SALT=0x77faf587e0fc3d1e22cbf8a1d0ee3f7cf7c6d3608714d8a4a3f1aadb23c32c6f
///   cast send 0x4e59b44847b379578588920cA78FbF26c0B4956C ${SALT}${INIT:2} \
///     --rpc-url https://rpc.elysium.kinetiq.xyz --ledger
contract ComputeSinkAddress is Script {
    address constant FACTORY = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address constant SETTER = 0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd;
    bytes32 constant SALT = keccak256("PolysiumVaultFeeSink.v1");
    /// @dev Pinned from FOUNDRY_PROFILE=sink. A source or compiler change reverts this script.
    bytes32 constant PINNED_INITCODE_HASH = 0x3a38473d06aa24981cce97f022ff40c89973c2c19d13d8a8db4eb12f033f4bb0;
    address constant PINNED = 0x66aAbb2bd5BDaD06Cd9956583D191e9a541546b5;

    function run() external view {
        bytes memory initCode = abi.encodePacked(type(VaultFeeSink).creationCode, abi.encode(SETTER));
        bytes32 initHash = keccak256(initCode);
        address predicted = address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), FACTORY, SALT, initHash))))
        );
        require(initHash == PINNED_INITCODE_HASH, "VaultFeeSink bytecode changed");
        require(predicted == PINNED, "CREATE2 address changed");
        require(SALT == 0x77faf587e0fc3d1e22cbf8a1d0ee3f7cf7c6d3608714d8a4a3f1aadb23c32c6f, "salt changed");
        uint256 size;
        assembly {
            size := extcodesize(predicted)
        }

        console2.log("setter", SETTER);
        console2.log("factory", FACTORY);
        console2.log("salt");
        console2.logBytes32(SALT);
        console2.log("initcodeHash");
        console2.logBytes32(initHash);
        console2.log("predicted", predicted);
        console2.log("existingCodeBytes", size);
        console2.log("creationBytes", initCode.length);
    }
}
