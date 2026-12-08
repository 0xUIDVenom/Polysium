// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {stdJson} from "forge-std/StdJson.sol";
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

/// @notice Creates markets from deployments/markets-<chainId>.json.
/// Refuses unless MARKETS=id1,id2 or TIER=0 is set. Up/Down rows are skipped unless INCLUDE_UPDOWN=true.
/// Prices and end times come only from that JSON. Defaults: SEED=750000000, MARKET_CAP=5000000000.
contract CreateMainnetMarkets is Script, StdCheats {
    using stdJson for string;

    uint256 constant UNIT = 1e6;
    uint256 constant DEFAULT_SEED = 750 * UNIT;
    uint256 constant DEFAULT_MARKET_CAP = 5_000 * UNIT;
    uint256 constant DEFAULT_GLOBAL = 50_000 * UNIT;
    uint256 constant DEFAULT_WALLET = 1_000 * UNIT;

    struct Spec {
        string id;
        string question;
        string rules;
        string category;
        string tag;
        string source;
        uint64 endTime;
        uint256 priceWad;
        int256 tier;
        bool updown;
    }

    /// @notice Ids that this env would create. Tests call this. It does not broadcast.
    function selectedIds() external view returns (string[] memory ids) {
        Spec[] memory specs = _selected();
        ids = new string[](specs.length);
        for (uint256 i; i < specs.length; i++) ids[i] = specs[i].id;
    }

    function run() external {
        require(block.chainid == 99901 || block.chainid == 99801, "chain 99901 or 99801 only");
        if (block.chainid == 99901) {
            string memory confirm = vm.envString("CONFIRM_MAINNET");
            require(keccak256(bytes(confirm)) == keccak256("polysium-mainnet-99901"), "CONFIRM_MAINNET");
        } else {
            string memory confirm = vm.envString("CONFIRM_TESTNET");
            require(keccak256(bytes(confirm)) == keccak256("polysium-testnet-99801"), "CONFIRM_TESTNET");
        }

        address resolver;
        uint256 seed;
        uint256 marketCap;
        uint256 globalFromEnv;
        uint256 walletCap;
        if (block.chainid == 99901) {
            _requireAddress("OWNER");
            resolver = _requireAddress("RESOLVER");
            seed = _requireUint("SEED");
            marketCap = _requireUint("MARKET_CAP");
            globalFromEnv = _requireUint("GLOBAL_CAP");
            walletCap = _requireUint("WALLET_CAP");
        } else {
            resolver = vm.envOr("RESOLVER", msg.sender);
            seed = vm.envOr("SEED", DEFAULT_SEED);
            marketCap = vm.envOr("MARKET_CAP", DEFAULT_MARKET_CAP);
            globalFromEnv = vm.envOr("GLOBAL_CAP", DEFAULT_GLOBAL);
            walletCap = vm.envOr("WALLET_CAP", DEFAULT_WALLET);
        }
        require(seed >= 100 * UNIT, "seed below 100 USDC");
        require(marketCap >= seed, "market cap below seed");

        Spec[] memory specs = _selected();
        require(specs.length > 0, "no markets to create");
        console2.log("markets file", _marketsPath());

        bool dry = vm.envOr("DRY_RUN", false);
        address quoteAddr = vm.envOr("QUOTE_TOKEN", address(0));
        if (quoteAddr == address(0)) {
            require(block.chainid == 99901, "QUOTE_TOKEN is required on testnet");
            quoteAddr = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
        }
        require(IQuoteSpend(quoteAddr).decimals() == 6, "quote must have 6 decimals");
        address exchangeAddr = vm.envOr("EXCHANGE", address(0));

        uint256 needed = seed * specs.length;
        uint256 globalCap = exchangeAddr == address(0) ? globalFromEnv : PolysiumExchange(exchangeAddr).globalCap();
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
            ex.setGlobalCap(globalFromEnv);
            ex.setWalletCap(walletCap);
            exchangeAddr = address(ex);
            console2.log("dry-run exchange", exchangeAddr);
        } else {
            ex = PolysiumExchange(exchangeAddr);
            if (dry) deal(quoteAddr, msg.sender, needed);
        }
        require(IQuoteSpend(quoteAddr).balanceOf(msg.sender) >= needed, "not enough USDC for the seeds");
        require(IQuoteSpend(quoteAddr).approve(exchangeAddr, needed), "approve");
        for (uint256 i; i < specs.length; i++) {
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

    function _selected() internal view returns (Spec[] memory chosen) {
        string memory marketsRaw = _raw("MARKETS");
        string memory tierRaw = _raw("TIER");
        bool marketsSet = bytes(marketsRaw).length != 0;
        bool tierSet = bytes(tierRaw).length != 0;
        require(marketsSet || tierSet, "Set MARKETS=id1,id2 or TIER=0. Refusing to create every market.");
        int256 tierWanted = tierSet ? int256(vm.parseUint(tierRaw)) : int256(0);
        bool includeUpdown = vm.envOr("INCLUDE_UPDOWN", false);

        Spec[] memory all = _load();
        uint256 n;
        for (uint256 i; i < all.length; i++) {
            if (_keep(all[i], marketsRaw, marketsSet, tierSet, tierWanted, includeUpdown)) n++;
        }
        chosen = new Spec[](n);
        uint256 w;
        for (uint256 i; i < all.length; i++) {
            if (!_keep(all[i], marketsRaw, marketsSet, tierSet, tierWanted, includeUpdown)) continue;
            chosen[w++] = all[i];
        }
    }

    function _keep(
        Spec memory spec,
        string memory marketsRaw,
        bool marketsSet,
        bool tierSet,
        int256 tierWanted,
        bool includeUpdown
    ) internal view returns (bool) {
        if (spec.updown && !includeUpdown) return false;
        if (!spec.updown && spec.endTime != 0 && spec.endTime <= block.timestamp) return false;
        if (marketsSet && !_listed(marketsRaw, spec.id)) return false;
        if (tierSet && spec.tier != tierWanted) return false;
        return true;
    }

    function _load() internal view returns (Spec[] memory specs) {
        string memory json = vm.readFile(_marketsPath());
        uint256 n = json.readUint(".count");
        specs = new Spec[](n);
        for (uint256 i; i < n; i++) {
            string memory base = string.concat(".markets[", vm.toString(i), "]");
            specs[i].id = json.readString(string.concat(base, ".id"));
            specs[i].question = json.readString(string.concat(base, ".question"));
            specs[i].rules = json.readString(string.concat(base, ".rules"));
            specs[i].category = json.readString(string.concat(base, ".category"));
            specs[i].tag = json.readString(string.concat(base, ".tag"));
            specs[i].source = json.readString(string.concat(base, ".source"));
            specs[i].endTime = uint64(json.readUint(string.concat(base, ".endTime")));
            specs[i].priceWad = vm.parseUint(json.readString(string.concat(base, ".initialPriceWad")));
            specs[i].tier = json.readInt(string.concat(base, ".tier"));
            specs[i].updown = json.readBool(string.concat(base, ".updown"));
        }
    }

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

    function _requireUint(string memory key) internal view returns (uint256) {
        string memory raw = _raw(key);
        require(bytes(raw).length != 0, string.concat(key, " is required on mainnet"));
        return vm.parseUint(raw);
    }

    function _marketsPath() internal view returns (string memory) {
        string memory configured = _raw("MARKETS_FILE");
        if (bytes(configured).length != 0) return configured;
        string memory name = block.chainid == 99801 ? "markets-99801.json" : "markets-99901.json";
        return string.concat(vm.projectRoot(), "/../deployments/", name);
    }

    function _listed(string memory csv, string memory id) internal pure returns (bool) {
        bytes memory b = bytes(csv);
        uint256 start;
        for (uint256 i; i <= b.length; i++) {
            if (i == b.length || b[i] == ",") {
                if (_sliceEq(b, start, i, id)) return true;
                start = i + 1;
            }
        }
        return false;
    }

    function _sliceEq(bytes memory b, uint256 start, uint256 end, string memory id) internal pure returns (bool) {
        while (start < end && (b[start] == " " || b[start] == "\t")) start++;
        while (end > start && (b[end - 1] == " " || b[end - 1] == "\t")) end--;
        bytes memory want = bytes(id);
        if (end - start != want.length) return false;
        for (uint256 i; i < want.length; i++) {
            if (b[start + i] != want[i]) return false;
        }
        return true;
    }
}
