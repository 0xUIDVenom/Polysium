// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

/// @notice Owner-run mainnet deployment. Do not run this from CI or an agent.
/// The stablecoin address is intentionally not hardcoded: pass QUOTE_TOKEN when the
/// mainnet collateral is chosen. The deployer key is read from PRIVATE_KEY.
///
///   export PRIVATE_KEY=0x...          # owner key, never commit
///   export CONFIRM_MAINNET=polysium-mainnet-99901
///   export QUOTE_TOKEN=0x...          # 6-decimal stable on Elysium mainnet
///   export FEE_RECIPIENT=0x...
///   export RESOLVER=0x...             # admin Safe that settles markets
///   export GLOBAL_CAP=2000000000000   # raw token units (6 decimals)
///
///   forge script script/DeployMainnet.s.sol:DeployMainnet \
///     --rpc-url https://rpc.elysium.kinetiq.xyz \
///     --broadcast
///
/// Markets are created afterwards by the same owner key, with fee 0 unless setMarketFee is called.
contract DeployMainnet is Script {
    function run() external {
        require(block.chainid == 99901, "mainnet chain id 99901 only");
        string memory confirm = vm.envString("CONFIRM_MAINNET");
        require(
            keccak256(bytes(confirm)) == keccak256("polysium-mainnet-99901"),
            "set CONFIRM_MAINNET=polysium-mainnet-99901"
        );
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address quoteAddr = vm.envAddress("QUOTE_TOKEN");
        address fees = vm.envAddress("FEE_RECIPIENT");
        address resolver = vm.envAddress("RESOLVER");
        uint256 cap = vm.envUint("GLOBAL_CAP");
        require(cap > 0, "GLOBAL_CAP");

        vm.startBroadcast(pk);
        PolysiumExchange ex = new PolysiumExchange(quoteAddr, fees);
        ex.setGlobalCap(cap);
        vm.stopBroadcast();

        console2.log("exchange", address(ex));
        console2.log("quote", quoteAddr);
        console2.log("feeRecipient", fees);
        console2.log("resolver", resolver);
        console2.log("globalCap", cap);
        console2.log("deployer", vm.addr(pk));
    }
}
