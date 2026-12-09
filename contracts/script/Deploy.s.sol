// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

/// @notice Deploys pUSD + the exchange and the curator's binary catalog.
/// Each market uses its own close time. Refuses every chain except Elysium
/// testnet (99801) and a local Anvil (31337).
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

        // Curator catalog, Dec 8 2026. endTime is close_utc. Yes price is starting_price_yes.
        _binary(ex, resolver, "Will BTC be at or above $47,000 at 16:00 UTC on Dec 15, 2026?", "YES if the Coinbase BTC-USD 1-minute candle opening at 16:00:00 UTC on Dec 15, 2026 is >= $47,000. Exact tie is YES. If that candle is missing, use the nearest prior close. If Coinbase is down, use Kraken then CoinGecko. No usable price within 24h voids the market.", "crypto", "Price", "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60", 1_797_350_400, 0.48e18);
        _binary(ex, resolver, "Will BTC be at or above $50,000 at 16:00 UTC on Dec 29, 2026?", "YES if the Coinbase BTC-USD 1-minute candle opening at 16:00:00 UTC on Dec 29, 2026 is >= $50,000. Exact tie is YES. If that candle is missing, use the nearest prior close. If Coinbase is down, use Kraken then CoinGecko. No usable price within 24h voids the market.", "crypto", "Price", "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60", 1_798_560_000, 0.26e18);
        _binary(ex, resolver, "Will ETH be at or above $1,500 at 16:00 UTC on Dec 15, 2026?", "YES if the Coinbase ETH-USD 1-minute candle opening at 16:00:00 UTC on Dec 15, 2026 is >= $1,500. Exact tie is YES. If that candle is missing, use the nearest prior close. If Coinbase is down, use Kraken then CoinGecko. No usable price within 24h voids the market.", "crypto", "Price", "https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=60", 1_797_350_400, 0.31e18);
        _binary(ex, resolver, "Will SOL be at or above $60 at 16:00 UTC on Dec 15, 2026?", "YES if the Coinbase SOL-USD 1-minute candle opening at 16:00:00 UTC on Dec 15, 2026 is >= $60. Exact tie is YES. If that candle is missing, use the nearest prior close. If Coinbase is down, use Kraken then CoinGecko. No usable price within 24h voids the market.", "crypto", "Price", "https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60", 1_797_350_400, 0.47e18);
        _binary(ex, resolver, "Will HYPE be at or above $60 at 16:00 UTC on Dec 22, 2026?", "YES if the Coinbase HYPE-USD 1-minute candle opening at 16:00:00 UTC on Dec 22, 2026 is >= $60. Exact tie is YES. If that candle is missing, use the nearest prior close. If Coinbase is down, use Kraken then CoinGecko. No usable price within 24h voids the market.", "crypto", "Price", "https://api.exchange.coinbase.com/products/HYPE-USD/candles?granularity=60", 1_797_955_200, 0.41e18);
        _binary(ex, resolver, "Will Arsenal beat Real Madrid in the Champions League on Dec 9?", "YES if Arsenal win after 90 minutes plus stoppage. Draw or a Real Madrid win is NO. No extra time. Trading closes at kick-off. Match not completed by Dec 12 23:59 UTC voids the market.", "sports", "Match", "https://www.bbc.co.uk/sport/football/live/cw808jljdgp2t", 1_796_846_400, 0.445e18);
        _binary(ex, resolver, "Will Liverpool beat FC Porto in the Champions League on Dec 9?", "YES if Liverpool win after 90 minutes plus stoppage. Draw or a Porto win is NO. No extra time. Trading closes at kick-off. Match not completed by Dec 12 23:59 UTC voids the market.", "sports", "Match", "https://www.uefa.com/uefachampionsleague/", 1_796_846_400, 0.655e18);
        _binary(ex, resolver, "Will Tyson Fury beat Anthony Joshua on Dec 11?", "YES if Fury wins by KO, TKO, RTD, DQ, or decision. Joshua winning is NO. Draw, no-contest, or a fight not held by Dec 14 23:59 UTC voids the market. Trading closes at 23:00 UTC.", "sports", "Fight", "https://www.matchroomboxing.com/events/fury-vs-joshua/", 1_797_030_000, 0.605e18);
        _binary(ex, resolver, "Will Arsenal beat Bournemouth in the Premier League on Dec 13?", "YES if Arsenal win after 90 minutes plus stoppage. Draw or a Bournemouth win is NO. Trading closes at kick-off. Match not completed by Dec 16 23:59 UTC voids the market.", "sports", "Match", "https://www.premierleague.com/en/matches", 1_797_170_400, 0.605e18);
        _binary(ex, resolver, "Will the Vikings beat the Patriots on Thursday Night Football, Dec 10?", "YES if the Minnesota Vikings win in regulation or overtime. A Patriots win is NO. A tie after overtime voids the market. Trading closes at kick-off, 8:15 PM ET.", "sports", "Match", "https://www.nfl.com/schedules/2026/by-week/week-14", 1_796_951_700, 0.68e18);
        _binary(ex, resolver, "Will the 49ers beat the Chargers on Thursday Night Football, Dec 17?", "YES if the San Francisco 49ers win in regulation or overtime. A Chargers win is NO. A tie after overtime voids the market. Trading closes at kick-off, 8:15 PM ET.", "sports", "Match", "https://www.nfl.com/schedules/2026/by-week/week-15", 1_797_556_500, 0.44e18);
        _binary(ex, resolver, "Will Indiana beat BYU in the College Football Playoff first round on Dec 18?", "YES if Indiana wins in regulation or overtime. A BYU win is NO. A replaced team, or a game not completed by Dec 23 23:59 UTC, voids the market. Trading closes at kick-off.", "sports", "Match", "https://collegefootballplayoff.com", 1_797_642_000, 0.47e18);

        // Testnet only: a short market so QA can settle and redeem without waiting for a catalog close.
        if (block.chainid == 99801) {
            _binary(ex, resolver, "QA: this market closes 45 minutes after deploy", "Test market for resolve and redeem. YES if the resolver settles outcome 0. Not a launch market.", "crypto", "QA", "https://polysium.app/resolution/qa", uint64(block.timestamp + 45 minutes), 0.5e18);
        }

        quote.mint(QA, 1_000 * UNIT);
        vm.stopBroadcast();
        console2.log("qa", QA);
        console2.log("chainId", block.chainid);
        console2.log("quote", address(quote));
        console2.log("exchange", address(ex));
        console2.log("resolver", resolver);
        console2.log("markets", ex.marketCount());
        console2.log("deployBlock", vm.getBlockNumber());

        string memory json = "deployment";
        vm.serializeUint(json, "chainId", block.chainid);
        vm.serializeAddress(json, "exchange", address(ex));
        vm.serializeAddress(json, "quote", address(quote));
        vm.serializeAddress(json, "resolver", resolver);
        string memory out = vm.serializeUint(json, "deployBlock", vm.getBlockNumber());
        string memory chain = vm.toString(block.chainid);
        string memory deploymentsPath = string.concat("../deployments/", chain, ".json");
        string memory publicPath = string.concat("../public/deployments/", chain, ".json");
        vm.writeJson(out, deploymentsPath);
        vm.writeJson(out, publicPath);
        console2.log("wrote", deploymentsPath);
        console2.log("wrote", publicPath);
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
        if (end <= block.timestamp) {
            console2.log("skip past close", question);
            return;
        }
        string[] memory names = new string[](2);
        names[0] = "Yes";
        names[1] = "No";
        ex.createMarket(question, rules, category, tag, names, false, end, resolver, 0, 0, SEED, CAP, source, openingPriceWad);
    }
}
