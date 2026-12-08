// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

/// @notice Deploys pUSD + the exchange and seeds a starter board.
/// Refuses every chain except Elysium testnet (99801) and a local Anvil (31337).
///
///   PRIVATE_KEY=0x... forge script script/Deploy.s.sol:Deploy \
///     --rpc-url https://testnet-rpc.elysium.kinetiq.xyz --broadcast
contract Deploy is Script {
    uint256 constant UNIT = 1e6;
    uint256 constant SEED = 1_000 * UNIT;
    uint256 constant CAP = 5_000 * UNIT;
    address constant QA = 0x4B25DCb1feab233e4fc89896739b5F177A2BbdF2;

    function run() external {
        require(block.chainid == 99801 || block.chainid == 31337, "refusing: testnet or local anvil only");
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address resolver = vm.envOr("RESOLVER", vm.addr(pk));

        vm.startBroadcast(pk);
        QuoteToken quote = new QuoteToken(true);
        PolysiumExchange ex = new PolysiumExchange(address(quote), vm.addr(pk));
        ex.setGlobalCap(50_000 * UNIT);
        ex.setWalletCap(1_000 * UNIT);
        quote.mint(vm.addr(pk), 200_000 * UNIT);
        quote.approve(address(ex), type(uint256).max);

        uint64 end = uint64(block.timestamp + 90 days);
        // Opening Yes price, 1e18 = 100%. Set in the same transaction as the seed.
        _binary(ex, resolver, "Bitcoin above $150k by July?", "Yes if a printed BTC spot composite trades at or above 150,000 before July 1, 00:00 UTC.", "crypto", "Price", "https://polysium.app/resolution/btc-150k", end, 0.18e18);
        _binary(ex, resolver, "Ether above $8,000 this quarter?", "Yes if a printed ETH spot composite trades at or above 8,000 before the quarter ends.", "crypto", "Price", "https://polysium.app/resolution/eth-8k", end, 0.22e18);
        _binary(ex, resolver, "HYPE above $80 this month?", "Yes if the Hyperliquid HYPE mark trades at or above 80 before month end, 00:00 UTC.", "crypto", "Price", "https://polysium.app/resolution/hype-80", end, 0.35e18);
        _binary(ex, resolver, "Brent above $90 before July?", "Yes if a front-month Brent print trades at or above 90 before July 1.", "commodities", "Fuel", "https://polysium.app/resolution/brent-90", end, 0.40e18);
        _binary(ex, resolver, "Major Gulf landfall this season?", "Yes if a major hurricane makes landfall on the US Gulf coast this season.", "climate", "Storm", "https://polysium.app/resolution/gulf-landfall", end, 0.25e18);

        string[] memory fed = new string[](4);
        fed[0] = "Hold";
        fed[1] = "Cut 25bps";
        fed[2] = "Cut 50bps";
        fed[3] = "Hike";
        ex.createMarket("Fed decision in March?", "Exactly one outcome settles Yes on the scheduled March decision.", "economics", "Rates", fed, false, end, resolver, 0, 0, SEED, CAP, "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", 0.45e18);

        string[] memory house = new string[](2);
        house[0] = "Democrats";
        house[1] = "Republicans";
        ex.createMarket("Who holds the House after the midterms?", "Settles to the party that seats a majority when the new House is sworn in.", "politics", "Elections", house, false, end, resolver, 0, 0, SEED, CAP, "https://clerk.house.gov/", 0.48e18);

        string[] memory match_ = new string[](3);
        match_[0] = "Harbor";
        match_[1] = "Draw";
        match_[2] = "Northshore";
        ex.createMarket("Harbor FC vs Northshore", "Full time, including stoppage. Extra time is a separate market.", "sports", "Soccer", match_, false, end, resolver, 0, 0, SEED, CAP, "https://polysium.app/resolution/harbor-fc", 0.42e18);

        quote.mint(QA, 1_000 * UNIT);
        vm.stopBroadcast();
        console2.log("qa", QA);
        console2.log("chainId", block.chainid);
        console2.log("quote", address(quote));
        console2.log("exchange", address(ex));
        console2.log("resolver", resolver);
        console2.log("markets", ex.marketCount());
    }

    function _binary(
        PolysiumExchange ex,
        address resolver,
        string memory question,
        string memory rules,
        string memory category,
        string memory tag,
        string memory source,
        uint64 end,
        uint256 openingPriceWad
    ) internal {
        string[] memory names = new string[](2);
        names[0] = "Yes";
        names[1] = "No";
        ex.createMarket(question, rules, category, tag, names, false, end, resolver, 0, 0, SEED, CAP, source, openingPriceWad);
    }
}
