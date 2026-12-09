// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {MulDiv} from "./MulDiv.sol";

interface IQuote {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

/// @title PolysiumExchange
/// @notice Fully collateralized outcome markets.
///
/// HIP-4 on HyperCore prices outcomes on a merged order book. This contract
/// keeps that payoff model and discovers price with a constant-product pool
/// over complete sets, which an EVM can settle without a matching engine.
///
/// One quote token locks one share of every outcome (a complete set).
/// Spot prices are in (0, 1) and sum to 1. A question pays 1 quote on exactly
/// one outcome. A scalar binary pays `f` on Yes and `1 - f` on No.
/// Opening a position is free. Selling and redeeming pay `feeBps`.
contract PolysiumExchange {
    uint8 public constant STATUS_OPEN = 0;
    uint8 public constant STATUS_SETTLED = 1;
    uint8 public constant STATUS_VOIDED = 2;

    /// @notice Launch fee is zero. A later redeploy can raise this.
    uint16 public constant MAX_FEE_BPS = 0;
    uint256 public constant MIN_RESERVE = 1e6;
    /// @notice $40. Two markets at this seed fit in a ~$100 USDC balance and leave a reserve.
    uint256 public constant MIN_SEED = 40e6;
    /// @notice Smallest buy or split, in quote units (1 USDC at 6 decimals).
    uint256 public constant MIN_ORDER = 1e6;
    /// @notice Opening price of outcome 0, in 1e18 wad. Pass 0 to open uniform.
    uint256 public constant MIN_PRICE_WAD = 0.01e18;
    uint256 public constant MAX_PRICE_WAD = 0.99e18;
    uint8 public constant MAX_OUTCOMES = 8;
    uint256 public constant WAD = 1e18;
    uint32 public constant FRACTION = 1_000_000;

    struct Market {
        address creator;
        address resolver;
        uint64 endTime;
        uint64 settledAt;
        uint16 feeBps;
        uint16 deployerFeeBps;
        uint8 outcomeCount;
        uint8 status;
        uint8 winner;
        bool scalar;
        uint32 settleFraction;
        uint256 collateral;
        uint256 collateralSnap;
        uint256 lpSupply;
    }

    struct Summary {
        string question;
        string category;
        string tag;
        string rules;
        uint64 endTime;
        uint64 settledAt;
        uint256 volume;
        uint256 collateral;
        uint32 settleFraction;
        uint16 feeBps;
        uint8 outcomeCount;
        uint8 status;
        uint8 winner;
        bool scalar;
        address resolver;
        string resolutionSource;
        uint256 marketCap;
    }

    IQuote public immutable quote;
    address public owner;
    address public pendingOwner;
    address public feeRecipient;
    bool public paused;
    /// @notice Sum of collateral locked across every market. Admin caps this.
    uint256 public totalTvl;
    /// @notice Hard ceiling on totalTvl. Zero blocks new deposits.
    uint256 public globalCap;
    /// @notice Max collateral one wallet may commit to one market. Zero disables the per-wallet cap.
    uint256 public walletCap;
    uint256 public marketCount;
    uint256 private _lock = 1;

    mapping(uint256 => Market) public markets;
    mapping(uint256 => string) public questions;
    mapping(uint256 => string) public rules;
    mapping(uint256 => string) public categories;
    mapping(uint256 => string) public tags;
    mapping(uint256 => mapping(uint8 => string)) public outcomeNames;
    mapping(uint256 => mapping(uint8 => uint256)) public reserves;
    mapping(uint256 => mapping(uint8 => uint256)) public outstandingAtSettle;
    mapping(uint256 => mapping(address => uint256)) public lpBalance;
    mapping(uint256 => uint256) public volume;
    mapping(uint256 => uint256) public marketCap;
    mapping(uint256 => mapping(address => uint256)) public walletCost;
    mapping(uint256 => string) public resolutionSources;
    mapping(uint256 => mapping(address => uint256)) public balanceOf;
    mapping(address => mapping(address => bool)) public isApprovedForAll;
    mapping(uint256 => uint256) public totalSupply;
    /// @notice Fees owed to the protocol recipient and to market creators. Pulled, never pushed.
    mapping(address => uint256) public feesOwed;

    event MarketCreated(
        uint256 indexed id,
        address indexed creator,
        address resolver,
        bool scalar,
        uint8 outcomeCount,
        uint16 feeBps,
        uint256 openingPriceWad
    );
    event Traded(
        uint256 indexed marketId,
        address indexed trader,
        uint8 outcome,
        bool isBuy,
        uint256 collateral,
        uint256 shares,
        uint256 priceWad
    );
    event Settled(uint256 indexed marketId, uint8 winner, uint32 settleFraction, bool voided);
    event MarketClosed(uint256 indexed marketId, uint64 endTime);
    event ResolverSet(uint256 indexed marketId, address indexed oldResolver, address indexed newResolver);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(bool paused);
    event FeesClaimed(address indexed account, uint256 amount);
    event Redeemed(uint256 indexed marketId, address indexed trader, uint256 gross, uint256 net);
    event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 amount);
    event ApprovalForAll(address indexed owner, address indexed operator, bool approved);
    event Transfer(address indexed from, address indexed to, uint256 id, uint256 amount);

    error NotOwner();
    error NotResolver();
    error PausedMarket();
    error BadStatus();
    error TooEarly();
    error BadOutcome();
    error FeeTooHigh();
    error SeedTooSmall();
    error Slippage();
    error Depth();
    error NothingToRedeem();
    error ZeroAddress();
    error Reentrancy();
    error CapExceeded();
    error Closed();
    error BadPrice();
    error OrderTooSmall();
    error BadQuote();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address quote_, address feeRecipient_) {
        if (quote_ == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
        if (IQuote(quote_).decimals() != 6) revert BadQuote();
        quote = IQuote(quote_);
        owner = msg.sender;
        feeRecipient = feeRecipient_;
    }

    /// @notice Pull accrued fees. A reverting or blocklisted recipient cannot freeze sells or redeems.
    function claimFees() external nonReentrant {
        uint256 amount = feesOwed[msg.sender];
        if (amount == 0) revert NothingToRedeem();
        feesOwed[msg.sender] = 0;
        _push(msg.sender, amount);
        emit FeesClaimed(msg.sender, amount);
    }

    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        pendingOwner = next;
        emit OwnershipTransferStarted(owner, next);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    function setFeeRecipient(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        feeRecipient = next;
    }

    function setPaused(bool next) external onlyOwner {
        paused = next;
        emit Paused(next);
    }

    function setGlobalCap(uint256 next) external onlyOwner {
        globalCap = next;
    }

    function setWalletCap(uint256 next) external onlyOwner {
        walletCap = next;
    }

    /// @notice Per-market collateral ceiling. Cannot be set below collateral already locked.
    function setMarketCap(uint256 id, uint256 next) external onlyOwner {
        if (markets[id].outcomeCount == 0) revert BadStatus();
        if (next < markets[id].collateral) revert CapExceeded();
        marketCap[id] = next;
    }

    function setResolutionSource(uint256 id, string calldata url) external onlyOwner {
        if (markets[id].outcomeCount == 0) revert BadStatus();
        resolutionSources[id] = url;
    }

    function setResolver(uint256 id, address next) external onlyOwner {
        Market storage m = markets[id];
        if (m.outcomeCount == 0) revert BadStatus();
        if (next == address(0)) revert ZeroAddress();
        address old = m.resolver;
        m.resolver = next;
        emit ResolverSet(id, old, next);
    }

    /// @notice Stop trading now. The owner or that market's resolver may call it. Merge and redeem stay open.
    function closeMarket(uint256 id) external {
        Market storage m = markets[id];
        if (m.outcomeCount == 0 || m.status != STATUS_OPEN) revert BadStatus();
        if (msg.sender != owner && msg.sender != m.resolver) revert NotResolver();
        if (block.timestamp >= m.endTime) revert Closed();
        m.endTime = uint64(block.timestamp);
        emit MarketClosed(id, m.endTime);
    }

    function tokenId(uint256 marketId, uint8 outcome) public pure returns (uint256) {
        return (marketId << 8) | uint256(outcome);
    }

    function setApprovalForAll(address operator, bool ok) external {
        isApprovedForAll[msg.sender][operator] = ok;
        emit ApprovalForAll(msg.sender, operator, ok);
    }

    function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes calldata) external {
        if (from != msg.sender && !isApprovedForAll[from][msg.sender]) revert NotOwner();
        if (to == address(0)) revert ZeroAddress();
        uint256 bal = balanceOf[id][from];
        require(bal >= amount, "balance");
        balanceOf[id][from] = bal - amount;
        balanceOf[id][to] += amount;
        emit TransferSingle(msg.sender, from, to, id, amount);
        emit Transfer(from, to, id, amount);
    }

    function createMarket(
        string calldata question,
        string calldata marketRules,
        string calldata category,
        string calldata tag,
        string[] calldata outcomes,
        bool scalar,
        uint64 endTime,
        address resolver,
        uint16 feeBps,
        uint16 deployerFeeBps,
        uint256 seed,
        uint256 cap,
        string calldata resolutionSource,
        uint256 openingPriceWad
    ) external onlyOwner nonReentrant returns (uint256 id) {
        if (paused) revert PausedMarket();
        uint256 n = outcomes.length;
        if (n < 2 || n > MAX_OUTCOMES) revert BadOutcome();
        if (scalar && n != 2) revert BadOutcome();
        if (feeBps > MAX_FEE_BPS || deployerFeeBps > 10_000) revert FeeTooHigh();
        if (seed < MIN_SEED) revert SeedTooSmall();
        if (endTime <= block.timestamp) revert TooEarly();
        if (resolver == address(0)) revert ZeroAddress();
        if (cap < seed || globalCap == 0 || totalTvl + seed > globalCap) revert CapExceeded();

        id = marketCount++;
        Market storage m = markets[id];
        m.creator = msg.sender;
        m.resolver = resolver;
        m.endTime = endTime;
        m.feeBps = feeBps;
        m.deployerFeeBps = deployerFeeBps;
        m.outcomeCount = uint8(n);
        m.scalar = scalar;
        m.collateral = seed;
        m.lpSupply = seed;
        lpBalance[id][msg.sender] = seed;
        marketCap[id] = cap;
        totalTvl += seed;
        resolutionSources[id] = resolutionSource;

        questions[id] = question;
        rules[id] = marketRules;
        categories[id] = category;
        tags[id] = tag;

        _pull(msg.sender, seed);
        for (uint8 i = 0; i < n; i++) {
            outcomeNames[id][i] = outcomes[i];
        }
        _seedReserves(id, uint8(n), seed, openingPriceWad);

        emit MarketCreated(id, msg.sender, resolver, scalar, uint8(n), feeBps, openingPriceWad);
    }

    /// @dev Reserve_i is proportional to 1/price_i. Inventory `seed - reserve` is minted to the
    /// creator in this same transaction so supply_i + reserve_i = seed and the book never prints
    /// a flat 1/n price that a later trade would have to correct.
    function _seedReserves(uint256 id, uint8 n, uint256 seed, uint256 openingPriceWad) internal {
        if (openingPriceWad == 0) {
            for (uint8 i = 0; i < n; i++) reserves[id][i] = seed;
            return;
        }
        if (openingPriceWad < MIN_PRICE_WAD || openingPriceWad > MAX_PRICE_WAD) revert BadPrice();

        uint256[] memory p = new uint256[](n);
        p[0] = openingPriceWad;
        uint256 rest = WAD - openingPriceWad;
        uint256 each = rest / (n - 1);
        if (each < MIN_PRICE_WAD) revert BadPrice();
        uint256 acc = openingPriceWad;
        for (uint8 i = 1; i < n - 1; i++) {
            p[i] = each;
            acc += each;
        }
        p[n - 1] = WAD - acc;
        if (p[n - 1] < MIN_PRICE_WAD) revert BadPrice();

        uint256 pMin = p[0];
        for (uint8 i = 1; i < n; i++) {
            if (p[i] < pMin) pMin = p[i];
        }
        for (uint8 i = 0; i < n; i++) {
            uint256 r = MulDiv.mulDiv(seed, pMin, p[i]);
            if (r < MIN_RESERVE || r > seed) revert Depth();
            reserves[id][i] = r;
            uint256 inventory = seed - r;
            if (inventory != 0) _mint(msg.sender, tokenId(id, i), inventory);
        }
    }

    function summary(uint256 id) external view returns (Summary memory s) {
        Market storage m = markets[id];
        s.question = questions[id];
        s.category = categories[id];
        s.tag = tags[id];
        s.rules = rules[id];
        s.endTime = m.endTime;
        s.settledAt = m.settledAt;
        s.volume = volume[id];
        s.collateral = m.collateral;
        s.settleFraction = m.settleFraction;
        s.feeBps = m.feeBps;
        s.outcomeCount = m.outcomeCount;
        s.status = m.status;
        s.winner = m.winner;
        s.scalar = m.scalar;
        s.resolver = m.resolver;
        s.resolutionSource = resolutionSources[id];
        s.marketCap = marketCap[id];
    }

    function outcomeBoard(uint256 id, address user)
        external
        view
        returns (string[] memory names, uint256[] memory prices, uint256[] memory balances, uint256[] memory pool)
    {
        uint8 n = markets[id].outcomeCount;
        names = new string[](n);
        prices = new uint256[](n);
        balances = new uint256[](n);
        pool = new uint256[](n);
        for (uint8 i = 0; i < n; i++) {
            names[i] = outcomeNames[id][i];
            prices[i] = priceWad(id, i);
            balances[i] = balanceOf[tokenId(id, i)][user];
            pool[i] = reserves[id][i];
        }
    }

    /// @dev price_i = (1 / r_i) / sum_j(1 / r_j), as a 1e18 wad. Prices sum to 1.
    function priceWad(uint256 id, uint8 outcome) public view returns (uint256) {
        uint8 n = markets[id].outcomeCount;
        if (outcome >= n) revert BadOutcome();
        uint256 sumInv;
        uint256 mine;
        for (uint8 j = 0; j < n; j++) {
            uint256 r = reserves[id][j];
            uint256 inv = MulDiv.mulDiv(WAD, WAD, r);
            sumInv += inv;
            if (j == outcome) mine = inv;
        }
        return MulDiv.mulDiv(mine, WAD, sumInv);
    }

    function quoteBuy(uint256 id, uint8 outcome, uint256 investment) public view returns (uint256 shares) {
        if (outcome >= markets[id].outcomeCount || investment == 0) revert BadOutcome();
        uint8 n = markets[id].outcomeCount;
        uint256 ending = reserves[id][outcome];
        for (uint8 j = 0; j < n; j++) {
            if (j == outcome) continue;
            uint256 r = reserves[id][j];
            ending = MulDiv.mulDivUp(ending, r, r + investment);
        }
        uint256 sum = reserves[id][outcome] + investment;
        if (sum <= ending) revert Depth();
        shares = sum - ending;
    }

    function quoteSell(uint256 id, uint8 outcome, uint256 shares) public view returns (uint256 proceeds, uint256 fee, uint256 net) {
        if (outcome >= markets[id].outcomeCount || shares == 0) revert BadOutcome();
        proceeds = _maxProceeds(id, outcome, shares);
        fee = MulDiv.mulDiv(proceeds, markets[id].feeBps, 10_000);
        net = proceeds - fee;
    }

    function buy(uint256 id, uint8 outcome, uint256 investment, uint256 minShares) external nonReentrant {
        Market storage m = markets[id];
        _requireBuyOrSplit(m);
        if (investment < MIN_ORDER) revert OrderTooSmall();
        uint256 shares = quoteBuy(id, outcome, investment);
        if (shares < minShares) revert Slippage();
        uint256 next = reserves[id][outcome] + investment - shares;
        if (next < MIN_RESERVE) revert Depth();
        _enforceCap(id, investment);
        _enforceWallet(id, msg.sender, investment);

        _pull(msg.sender, investment);
        reserves[id][outcome] = next;
        uint8 n = m.outcomeCount;
        for (uint8 j = 0; j < n; j++) {
            if (j != outcome) reserves[id][j] += investment;
        }
        m.collateral += investment;
        totalTvl += investment;
        walletCost[id][msg.sender] += investment;
        volume[id] += investment;
        _mint(msg.sender, tokenId(id, outcome), shares);
        _boundPrices(id);
        emit Traded(id, msg.sender, outcome, true, investment, shares, priceWad(id, outcome));
    }

    function sell(uint256 id, uint8 outcome, uint256 shares, uint256 minNet) external nonReentrant {
        Market storage m = markets[id];
        _requireSell(m);
        (uint256 proceeds, uint256 fee, uint256 net) = quoteSell(id, outcome, shares);
        if (net < minNet) revert Slippage();
        if (proceeds == 0) revert Depth();

        _burn(msg.sender, tokenId(id, outcome), shares);
        reserves[id][outcome] = reserves[id][outcome] + shares - proceeds;
        uint8 n = m.outcomeCount;
        for (uint8 j = 0; j < n; j++) {
            if (j == outcome) continue;
            reserves[id][j] -= proceeds;
        }
        if (reserves[id][outcome] < MIN_RESERVE) revert Depth();
        m.collateral -= proceeds;
        totalTvl -= proceeds;
        _releaseCost(id, msg.sender, proceeds);
        volume[id] += proceeds;
        _payFee(m, fee);
        _push(msg.sender, net);
        _boundPrices(id);
        emit Traded(id, msg.sender, outcome, false, proceeds, shares, priceWad(id, outcome));
    }

    /// @notice Lock `amount` quote and receive one share of every outcome.
    function split(uint256 id, uint256 amount) external nonReentrant {
        Market storage m = markets[id];
        _requireBuyOrSplit(m);
        if (amount < MIN_ORDER) revert OrderTooSmall();
        _enforceCap(id, amount);
        _enforceWallet(id, msg.sender, amount);
        _pull(msg.sender, amount);
        m.collateral += amount;
        totalTvl += amount;
        walletCost[id][msg.sender] += amount;
        uint8 n = m.outcomeCount;
        for (uint8 i = 0; i < n; i++) {
            _mint(msg.sender, tokenId(id, i), amount);
        }
    }

    /// @notice Return one share of every outcome and unlock `amount` quote. No fee.
    function merge(uint256 id, uint256 amount) external nonReentrant {
        Market storage m = markets[id];
        _requireMerge(m);
        require(amount > 0, "amount");
        uint8 n = m.outcomeCount;
        for (uint8 i = 0; i < n; i++) {
            _burn(msg.sender, tokenId(id, i), amount);
        }
        m.collateral -= amount;
        totalTvl -= amount;
        _releaseCost(id, msg.sender, amount);
        _push(msg.sender, amount);
    }

    function settle(uint256 id, uint8 winner) external {
        Market storage m = markets[id];
        if (msg.sender != m.resolver) revert NotResolver();
        if (m.status != STATUS_OPEN) revert BadStatus();
        if (block.timestamp < m.endTime) revert TooEarly();
        if (m.scalar) revert BadStatus();
        if (winner >= m.outcomeCount) revert BadOutcome();
        m.status = STATUS_SETTLED;
        m.winner = winner;
        m.settleFraction = winner == 0 ? FRACTION : 0;
        m.settledAt = uint64(block.timestamp);
        _snapshot(id);
        emit Settled(id, winner, m.settleFraction, false);
    }

    function settleScalar(uint256 id, uint32 fraction) external {
        Market storage m = markets[id];
        if (msg.sender != m.resolver) revert NotResolver();
        if (m.status != STATUS_OPEN || !m.scalar) revert BadStatus();
        if (block.timestamp < m.endTime) revert TooEarly();
        if (fraction > FRACTION) revert BadOutcome();
        m.status = STATUS_SETTLED;
        m.settleFraction = fraction;
        m.winner = fraction == FRACTION ? 0 : 1;
        m.settledAt = uint64(block.timestamp);
        _snapshot(id);
        emit Settled(id, m.winner, fraction, false);
    }

    /// @notice Resolver only. Before endTime, only if nobody but the seed holds shares.
    function voidMarket(uint256 id) external {
        Market storage m = markets[id];
        if (m.outcomeCount == 0) revert BadStatus();
        if (msg.sender != m.resolver) revert NotResolver();
        if (m.status != STATUS_OPEN) revert BadStatus();
        if (block.timestamp < m.endTime && !_seedOnly(id)) revert BadStatus();
        m.status = STATUS_VOIDED;
        m.settledAt = uint64(block.timestamp);
        _snapshot(id);
        emit Settled(id, 0, 0, true);
    }

    function redeem(uint256 id) external nonReentrant returns (uint256 net) {
        Market storage m = markets[id];
        if (m.status == STATUS_OPEN) revert BadStatus();
        uint256 gross;
        uint8 n = m.outcomeCount;
        for (uint8 i = 0; i < n; i++) {
            uint256 tid = tokenId(id, i);
            uint256 bal = balanceOf[tid][msg.sender];
            if (bal == 0) continue;
            _burn(msg.sender, tid, bal);
            gross += _gross(m, id, i, bal);
        }
        if (gross == 0) revert NothingToRedeem();
        net = _payout(m, id, gross);
    }

    function redeemLiquidity(uint256 id, uint256 lpAmount) external nonReentrant returns (uint256 net) {
        Market storage m = markets[id];
        if (m.status == STATUS_OPEN) revert BadStatus();
        uint256 supply = m.lpSupply;
        require(lpAmount > 0 && lpBalance[id][msg.sender] >= lpAmount && supply >= lpAmount, "lp");
        uint8 n = m.outcomeCount;
        uint256[] memory slices = new uint256[](n);
        uint256 gross;
        for (uint8 i = 0; i < n; i++) {
            slices[i] = MulDiv.mulDiv(reserves[id][i], lpAmount, supply);
            gross += _gross(m, id, i, slices[i]);
        }
        if (gross == 0) revert NothingToRedeem();
        for (uint8 i = 0; i < n; i++) {
            reserves[id][i] -= slices[i];
        }
        lpBalance[id][msg.sender] -= lpAmount;
        m.lpSupply = supply - lpAmount;
        net = _payout(m, id, gross);
    }

    function _payout(Market storage m, uint256 id, uint256 gross) internal returns (uint256 net) {
        uint256 fee = m.status == STATUS_VOIDED ? 0 : MulDiv.mulDiv(gross, m.feeBps, 10_000);
        net = gross - fee;
        m.collateral -= gross;
        totalTvl -= gross;
        _releaseCost(id, msg.sender, gross);
        _payFee(m, fee);
        _push(msg.sender, net);
        emit Redeemed(id, msg.sender, gross, net);
    }

    function _gross(Market storage m, uint256 id, uint8 outcome, uint256 amount) internal view returns (uint256) {
        uint256 out = outstandingAtSettle[id][outcome];
        if (out == 0 || amount == 0) return 0;
        uint256 snap = m.collateralSnap;
        if (m.status == STATUS_VOIDED) {
            return MulDiv.mulDiv(amount, snap, out * uint256(m.outcomeCount));
        }
        if (m.scalar) {
            uint256 num = outcome == 0 ? uint256(m.settleFraction) : uint256(FRACTION - m.settleFraction);
            return MulDiv.mulDiv(MulDiv.mulDiv(amount, num, FRACTION), snap, out);
        }
        if (outcome != m.winner) return 0;
        return MulDiv.mulDiv(amount, snap, out);
    }

    function _snapshot(uint256 id) internal {
        Market storage m = markets[id];
        m.collateralSnap = m.collateral;
        uint8 n = m.outcomeCount;
        for (uint8 i = 0; i < n; i++) {
            outstandingAtSettle[id][i] = totalSupply[tokenId(id, i)] + reserves[id][i];
        }
    }

    function _maxProceeds(uint256 id, uint8 outcome, uint256 shares) internal view returns (uint256) {
        uint8 n = markets[id].outcomeCount;
        uint256 hi = reserves[id][outcome] + shares - MIN_RESERVE;
        for (uint8 j = 0; j < n; j++) {
            if (j == outcome) continue;
            uint256 cap = reserves[id][j] - MIN_RESERVE;
            if (cap < hi) hi = cap;
        }
        uint256 lo;
        while (lo < hi) {
            uint256 mid = (lo + hi + 1) / 2;
            if (_preserves(id, outcome, shares, mid, n)) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    }

    function _preserves(uint256 id, uint8 outcome, uint256 shares, uint256 proceeds, uint8 n) internal view returns (bool) {
        if (proceeds == 0) return true;
        uint256 acc = WAD;
        for (uint8 j = 0; j < n; j++) {
            uint256 beforeR = reserves[id][j];
            uint256 afterR = j == outcome ? beforeR + shares - proceeds : beforeR - proceeds;
            if (afterR == 0) return false;
            acc = MulDiv.mulDiv(acc, afterR, beforeR);
        }
        return acc >= WAD;
    }

    /// @dev Every outcome price after the trade must stay in [0.01, 0.99].
    function _boundPrices(uint256 id) internal view {
        uint8 n = markets[id].outcomeCount;
        for (uint8 j = 0; j < n; j++) {
            uint256 p = priceWad(id, j);
            if (p < MIN_PRICE_WAD || p > MAX_PRICE_WAD) revert BadPrice();
        }
    }

    function _enforceCap(uint256 id, uint256 add) internal view {
        if (markets[id].collateral + add > marketCap[id] || totalTvl + add > globalCap) revert CapExceeded();
    }

    function _enforceWallet(uint256 id, address user, uint256 add) internal view {
        if (walletCap != 0 && walletCost[id][user] + add > walletCap) revert CapExceeded();
    }

    function _releaseCost(uint256 id, address user, uint256 sub) internal {
        uint256 cur = walletCost[id][user];
        walletCost[id][user] = cur > sub ? cur - sub : 0;
    }

    /// @dev True when the only shares are the creator's opening inventory.
    function _seedOnly(uint256 id) internal view returns (bool) {
        if (volume[id] != 0) return false;
        address creator = markets[id].creator;
        uint8 n = markets[id].outcomeCount;
        for (uint8 i = 0; i < n; i++) {
            uint256 tid = tokenId(id, i);
            if (totalSupply[tid] != balanceOf[tid][creator]) return false;
        }
        return true;
    }

    /// @notice Buy and split: paused, open, and strictly before endTime.
    function _requireBuyOrSplit(Market storage m) internal view {
        if (paused) revert PausedMarket();
        if (m.status != STATUS_OPEN || m.outcomeCount == 0) revert BadStatus();
        if (block.timestamp >= m.endTime) revert Closed();
    }

    /// @notice Sell is trading: blocked at endTime, still allowed while paused.
    function _requireSell(Market storage m) internal view {
        if (m.status != STATUS_OPEN || m.outcomeCount == 0) revert BadStatus();
        if (block.timestamp >= m.endTime) revert Closed();
    }

    /// @notice Merge stays open through pause and after endTime, until settle or void.
    function _requireMerge(Market storage m) internal view {
        if (m.status != STATUS_OPEN || m.outcomeCount == 0) revert BadStatus();
    }

    function _payFee(Market storage m, uint256 fee) internal {
        if (fee == 0) return;
        uint256 toCreator = MulDiv.mulDiv(fee, m.deployerFeeBps, 10_000);
        uint256 toProtocol = fee - toCreator;
        if (toCreator > 0) feesOwed[m.creator] += toCreator;
        if (toProtocol > 0) feesOwed[feeRecipient] += toProtocol;
    }

    function _pull(address from, uint256 amount) internal {
        require(quote.transferFrom(from, address(this), amount), "pull");
    }

    function _push(address to, uint256 amount) internal {
        if (amount == 0) return;
        require(quote.transfer(to, amount), "push");
    }

    function _mint(address to, uint256 id, uint256 amount) internal {
        balanceOf[id][to] += amount;
        totalSupply[id] += amount;
        emit TransferSingle(msg.sender, address(0), to, id, amount);
        emit Transfer(address(0), to, id, amount);
    }

    function _burn(address from, uint256 id, uint256 amount) internal {
        uint256 bal = balanceOf[id][from];
        require(bal >= amount, "balance");
        balanceOf[id][from] = bal - amount;
        totalSupply[id] -= amount;
        emit TransferSingle(msg.sender, from, address(0), id, amount);
        emit Transfer(from, address(0), id, amount);
    }
}
