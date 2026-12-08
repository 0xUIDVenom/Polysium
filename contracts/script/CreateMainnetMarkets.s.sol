// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";

interface IQuoteSpend {
    function decimals() external view returns (uint8);
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
}

/// @dev Broadcast stand-in used only when DRY_RUN has no exchange yet.
/// Foundry does not replay cheatcode balances onto the live USDC proxy.
contract DryRunQuote {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function decimals() external pure returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(balanceOf[from] >= amount, "balance");
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// @notice Creates the 15 launch markets and the four 5-minute Up/Down markets.
/// Set ONLY_ID to create a single market. Seeds come from SEED (default $100, the contract minimum).
contract CreateMainnetMarkets is Script, StdCheats {
    uint256 constant UNIT = 1e6;
    uint256 constant DEFAULT_SEED = 100 * UNIT;
    uint256 constant DEFAULT_MARKET_CAP = 200 * UNIT;

    struct Spec {
        string id;
        string question;
        string rules;
        string category;
        string tag;
        string source;
        uint64 endTime;
        uint256 priceWad;
        bool updown;
    }

    function run() external {
        require(block.chainid == 99901, "mainnet chain id 99901 only");
        string memory confirm = vm.envString("CONFIRM_MAINNET");
        require(keccak256(bytes(confirm)) == keccak256("polysium-mainnet-99901"), "CONFIRM_MAINNET");

        bool dry = vm.envOr("DRY_RUN", false);
        address quoteAddr = vm.envOr("QUOTE_TOKEN", address(0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65));
        require(IQuoteSpend(quoteAddr).decimals() == 6, "quote must have 6 decimals");
        address exchangeAddr = vm.envOr("EXCHANGE", address(0));

        address resolver = vm.envOr("RESOLVER", msg.sender);
        uint256 seed = vm.envOr("SEED", DEFAULT_SEED);
        uint256 marketCap = vm.envOr("MARKET_CAP", DEFAULT_MARKET_CAP);
        require(seed >= 100 * UNIT, "seed below 100 USDC");
        require(marketCap >= seed, "market cap below seed");
        string memory only = vm.envOr("ONLY_ID", string(""));

        Spec[] memory specs = _specs();
        uint256 needed;
        uint256 count;
        for (uint256 i; i < specs.length; i++) {
            if (bytes(only).length != 0 && keccak256(bytes(only)) != keccak256(bytes(specs[i].id))) continue;
            if (!specs[i].updown && specs[i].endTime <= block.timestamp) {
                console2.log("skip past close", specs[i].id);
                continue;
            }
            needed += seed;
            count++;
        }
        require(count > 0, "no markets to create");
        uint256 globalCap = exchangeAddr == address(0)
            ? vm.envOr("GLOBAL_CAP", uint256(2_000 * UNIT))
            : PolysiumExchange(exchangeAddr).globalCap();
        require(needed <= globalCap, "seeds exceed global cap; lower SEED or raise the cap");

        if (dry) vm.deal(msg.sender, 1 ether);

        vm.startBroadcast();
        PolysiumExchange ex;
        if (exchangeAddr == address(0)) {
            require(dry, "EXCHANGE is required");
            DryRunQuote standIn = new DryRunQuote();
            standIn.mint(msg.sender, needed);
            quoteAddr = address(standIn);
            console2.log("dry-run stand-in quote (6 decimals)", quoteAddr);
            ex = new PolysiumExchange(quoteAddr, msg.sender);
            ex.setGlobalCap(vm.envOr("GLOBAL_CAP", uint256(2_000 * UNIT)));
            ex.setWalletCap(vm.envOr("WALLET_CAP", uint256(100 * UNIT)));
            exchangeAddr = address(ex);
            console2.log("dry-run exchange", exchangeAddr);
        } else {
            ex = PolysiumExchange(exchangeAddr);
            if (dry) deal(quoteAddr, msg.sender, needed);
        }
        require(IQuoteSpend(quoteAddr).balanceOf(msg.sender) >= needed, "not enough USDC for the seeds");
        require(IQuoteSpend(quoteAddr).approve(exchangeAddr, needed), "approve");
        for (uint256 i; i < specs.length; i++) {
            if (bytes(only).length != 0 && keccak256(bytes(only)) != keccak256(bytes(specs[i].id))) continue;
            uint64 endTime = specs[i].endTime;
            if (specs[i].updown) endTime = uint64(block.timestamp + 5 minutes);
            if (endTime <= block.timestamp) continue;
            string[] memory names = new string[](2);
            if (specs[i].updown) {
                names[0] = "Up";
                names[1] = "Down";
            } else {
                names[0] = "Yes";
                names[1] = "No";
            }
            uint256 id = ex.createMarket(
                specs[i].question,
                specs[i].rules,
                specs[i].category,
                specs[i].tag,
                names,
                false,
                endTime,
                resolver,
                0,
                0,
                seed,
                marketCap,
                specs[i].source,
                specs[i].priceWad
            );
            console2.log("created", specs[i].id);
            console2.log("  marketId", id);
        }
        vm.stopBroadcast();
        console2.log("markets now", ex.marketCount());
    }

    function _specs() internal pure returns (Spec[] memory s) {
        s = new Spec[](19);
        s[0] = _b("btc-ge-47000-dec15", "Will BTC be at or above $47,000 at 16:00 UTC on Dec 15, 2026?", "YES if the Coinbase BTC-USD 1-minute candle opening at 16:00:00 UTC on Dec 15, 2026 is at or above $47,000. An exact tie is YES.", "crypto", "Price", "https://www.coinbase.com/advanced-trade/spot/BTC-USD", 1_797_350_400, 0.48e18);
        s[1] = _b("btc-ge-50000-dec29", "Will BTC be at or above $50,000 at 16:00 UTC on Dec 29, 2026?", "YES if the Coinbase BTC-USD 1-minute candle opening at 16:00:00 UTC on Dec 29, 2026 is at or above $50,000. An exact tie is YES.", "crypto", "Price", "https://www.coinbase.com/advanced-trade/spot/BTC-USD", 1_798_560_000, 0.26e18);
        s[2] = _b("eth-ge-1500-dec15", "Will ETH be at or above $1,500 at 16:00 UTC on Dec 15, 2026?", "YES if the Coinbase ETH-USD 1-minute candle opening at 16:00:00 UTC on Dec 15, 2026 is at or above $1,500. An exact tie is YES.", "crypto", "Price", "https://www.coinbase.com/advanced-trade/spot/ETH-USD", 1_797_350_400, 0.31e18);
        s[3] = _b("sol-ge-60-dec15", "Will SOL be at or above $60 at 16:00 UTC on Dec 15, 2026?", "YES if the Coinbase SOL-USD 1-minute candle opening at 16:00:00 UTC on Dec 15, 2026 is at or above $60. An exact tie is YES.", "crypto", "Price", "https://www.coinbase.com/advanced-trade/spot/SOL-USD", 1_797_350_400, 0.47e18);
        s[4] = _b("hype-ge-60-dec22", "Will HYPE be at or above $60 at 16:00 UTC on Dec 22, 2026?", "YES if the Coinbase HYPE-USD 1-minute candle opening at 16:00:00 UTC on Dec 22, 2026 is at or above $60. An exact tie is YES.", "crypto", "Price", "https://www.coinbase.com/advanced-trade/spot/HYPE-USD", 1_797_955_200, 0.41e18);
        s[5] = _b("fed-hike-dec", "Will the Fed hike at the December 2026 meeting?", "YES if the FOMC raises the target range at the December 2026 meeting. A hold or a cut is NO.", "macro", "Rates", "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", 1_796_842_800, 0.62e18);
        s[6] = _b("cpi-nov-mom", "Will November 2026 CPI be at or above 0.3% month over month?", "YES if the BLS seasonally adjusted CPI-U percent change for November 2026 is at or above 0.3. An exact 0.3 print is YES.", "macro", "Inflation", "https://www.bls.gov/cpi/", 1_796_909_400, 0.22e18);
        s[7] = _b("arsenal-beat-real-madrid", "Will Arsenal beat Real Madrid in the Champions League on Dec 9?", "YES if Arsenal win after 90 minutes plus stoppage. A draw or a Real Madrid win is NO.", "sports", "Match", "https://www.uefa.com/uefachampionsleague/", 1_796_846_400, 0.445e18);
        s[8] = _b("liverpool-beat-porto", "Will Liverpool beat FC Porto in the Champions League on Dec 9?", "YES if Liverpool win after 90 minutes plus stoppage. A draw or a Porto win is NO.", "sports", "Match", "https://www.uefa.com/uefachampionsleague/", 1_796_846_400, 0.655e18);
        s[9] = _b("fury-beat-joshua", "Will Tyson Fury beat Anthony Joshua on Dec 11?", "YES if Fury wins by KO, TKO, RTD, DQ, or decision. A Joshua win is NO. A draw or no-contest voids the market.", "sports", "Fight", "https://www.matchroomboxing.com/events/fury-vs-joshua/", 1_797_030_000, 0.605e18);
        s[10] = _b("arsenal-beat-bournemouth", "Will Arsenal beat Bournemouth in the Premier League on Dec 13?", "YES if Arsenal win after 90 minutes plus stoppage. A draw or a Bournemouth win is NO.", "sports", "Match", "https://www.premierleague.com/en/matches", 1_797_170_400, 0.605e18);
        s[11] = _b("vikings-beat-patriots", "Will the Vikings beat the Patriots on Thursday Night Football, Dec 10?", "YES if the Minnesota Vikings win in regulation or overtime. A Patriots win is NO. A tie voids the market.", "sports", "Match", "https://www.nfl.com/schedules/2026/by-week/week-14", 1_796_951_700, 0.68e18);
        s[12] = _b("49ers-beat-chargers", "Will the 49ers beat the Chargers on Thursday Night Football, Dec 17?", "YES if the San Francisco 49ers win in regulation or overtime. A Chargers win is NO. A tie voids the market.", "sports", "Match", "https://www.nfl.com/schedules/2026/by-week/week-15", 1_797_556_500, 0.44e18);
        s[13] = _b("indiana-beat-byu-cfp", "Will Indiana beat BYU in the College Football Playoff first round on Dec 18?", "YES if Indiana wins in regulation or overtime. A BYU win is NO.", "sports", "Match", "https://collegefootballplayoff.com", 1_797_642_000, 0.47e18);
        s[14] = _b("gta-vi-goty", "Will GTA VI win Game of the Year at The Game Awards?", "YES if Grand Theft Auto VI is named Game of the Year at The Game Awards 2026. Any other winner is NO.", "culture", "Awards", "https://thegameawards.com/", 1_796_952_600, 0.72e18);
        s[15] = _u("btc-up-5m", "BTC Up or Down, 5 minutes", "https://www.coinbase.com/advanced-trade/spot/BTC-USD", 0.51e18);
        s[16] = _u("eth-up-5m", "ETH Up or Down, 5 minutes", "https://www.coinbase.com/advanced-trade/spot/ETH-USD", 0.48e18);
        s[17] = _u("sol-up-5m", "SOL Up or Down, 5 minutes", "https://www.coinbase.com/advanced-trade/spot/SOL-USD", 0.46e18);
        s[18] = _u("hype-up-5m", "HYPE Up or Down, 5 minutes", "https://www.coinbase.com/advanced-trade/spot/HYPE-USD", 0.53e18);
    }

    function _b(string memory id, string memory question, string memory rules, string memory category, string memory tag, string memory source, uint64 endTime, uint256 priceWad) internal pure returns (Spec memory) {
        return Spec(id, question, rules, category, tag, source, endTime, priceWad, false);
    }

    function _u(string memory id, string memory question, string memory source, uint256 priceWad) internal pure returns (Spec memory) {
        return Spec(id, question, "UP if the price at the end of the 5-minute window is greater than or equal to the price at the start.", "crypto", "UpDown", source, 0, priceWad, true);
    }
}
