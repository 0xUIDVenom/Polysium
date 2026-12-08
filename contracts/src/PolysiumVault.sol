// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PolysiumPriceFeed} from "./PolysiumPriceFeed.sol";

interface IQuote6 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title PolysiumVault
/// @notice HIP-4 vault that starts at zero. `fund()` adds USDC and mints no shares,
///         which is how the fee sink tops the book up. Depositors get shares at a
///         NAV that uses a virtual-share offset and dead shares, so a donation
///         while nobody has deposited cannot be captured by a one-wei deposit.
///         A stale or closed position is worth nothing on the way out, and that
///         path does not revert. Trading needs a signed mid inside the transaction,
///         stays inside ±3¢, and stops at the pre-close cutoff.
contract PolysiumVault {
    uint256 public constant FEE_BPS = 100;
    uint256 public constant TEAM_FEE_BPS = 100;
    uint256 public constant BAND = 300;
    uint16 public constant MIN_TRADE_PX = 100;
    uint16 public constant MAX_TRADE_PX = 9900;
    uint256 public constant RISK_DIVISOR = 10;
    uint256 public constant DEAD_SHARES = 1_000_000;
    uint256 public constant VIRTUAL_SHARES = 1_000_000;
    uint256 public constant VIRTUAL_ASSETS = 1;
    uint256 public constant MIN_DEPOSIT = 1e6;
    uint256 public constant EXIT_FEE_BPS = 50;
    uint256 public constant CHALLENGE = 24 hours;
    uint256 public constant MAX_ACTIVE = 64;
    address public constant DEAD = address(0xdead);

    IQuote6 public immutable quote;
    PolysiumPriceFeed public immutable feed;
    address public owner;
    address public pendingOwner;
    address public treasury;
    bool public routeTeamToVault = true;
    uint256 public walletCap = 100e6;

    uint256 public cash;
    uint256 public locked;
    uint256 public teamFees;
    uint256 public totalShares;
    uint256 public marketCount;
    uint256 public vaultFeesAccrued;
    mapping(address => uint256) public sharesOf;
    mapping(address => uint256) public spent;

    struct Market {
        bytes32 questionHash;
        uint64 closeTime;
        uint32 preClose;
        uint64 lastAt;
        uint16 lastPx;
        uint8 status;
        uint8 winner;
        uint64 proposeAt;
        uint32 hip4;
        uint256 vaultYes;
        uint256 vaultNo;
        uint256 lockedM;
    }

    mapping(uint256 => Market) public markets;
    mapping(uint256 => mapping(address => uint256)) public yesOf;
    mapping(uint256 => mapping(address => uint256)) public noOf;
    uint256[] public active;
    mapping(uint256 => uint256) public activePos;

    event MarketCreated(uint256 indexed id, bytes32 questionHash, uint64 closeTime, uint32 hip4);
    event Donated(address indexed from, uint256 amount);
    event Deposited(address indexed who, uint256 assets, uint256 shares);
    event Withdrawn(address indexed who, uint256 assets, uint256 shares);
    event Traded(uint256 indexed id, address indexed who, bool yes, bool buy, uint256 face, uint256 cost, uint16 px);
    event Split(uint256 indexed id, address indexed who, uint256 face);
    event Merged(uint256 indexed id, address indexed who, uint256 face);
    event Proposed(uint256 indexed id, uint8 winner);
    event Finalized(uint256 indexed id, uint8 winner);
    event Redeemed(uint256 indexed id, address indexed who, uint256 amount);
    event TeamFeesRouted(bool toVault);
    event TeamFeesWithdrawn(address indexed to, uint256 amount);

    error NotOwner();
    error Closed();
    error Empty();
    error Band();
    error Cash();
    error Cap();
    error Amount();
    error Stale();
    error Status();
    error Early();
    error ZeroAddress();
    error Frozen();
    error Shares();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address quote_, address feed_, address treasury_) {
        if (quote_ == address(0) || feed_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        quote = IQuote6(quote_);
        feed = PolysiumPriceFeed(feed_);
        treasury = treasury_;
        owner = msg.sender;
        totalShares = DEAD_SHARES;
        sharesOf[DEAD] = DEAD_SHARES;
    }

    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        pendingOwner = next;
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        owner = msg.sender;
        pendingOwner = address(0);
    }

    function setTreasury(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        treasury = next;
    }

    function setRouteTeamToVault(bool on) external onlyOwner {
        routeTeamToVault = on;
        emit TeamFeesRouted(on);
    }

    function setWalletCap(uint256 cap) external onlyOwner {
        walletCap = cap;
    }

    /// @notice USDC in, no shares out. The fee sink is the intended caller.
    function fund(uint256 amount) external {
        if (amount == 0) revert Amount();
        _pull(msg.sender, amount);
        cash += amount;
        emit Donated(msg.sender, amount);
    }

    function createMarket(bytes32 questionHash, uint64 closeTime, uint32 preClose, uint32 hip4)
        external
        onlyOwner
        returns (uint256 id)
    {
        if (closeTime <= block.timestamp + preClose) revert Closed();
        if (marketCount == MAX_ACTIVE) revert Cap();
        id = ++marketCount;
        markets[id] = Market({
            questionHash: questionHash,
            closeTime: closeTime,
            preClose: preClose,
            lastAt: 0,
            lastPx: 0,
            status: 0,
            winner: 0,
            proposeAt: 0,
            hip4: hip4,
            vaultYes: 0,
            vaultNo: 0,
            lockedM: 0
        });
        emit MarketCreated(id, questionHash, closeTime, hip4);
    }

    function deposit(uint256 assets) external returns (uint256 shares) {
        if (assets < MIN_DEPOSIT) revert Amount();
        uint256 nav = _nav(true);
        shares = assets * (totalShares + VIRTUAL_SHARES) / (nav + VIRTUAL_ASSETS);
        if (shares == 0) revert Shares();
        _pull(msg.sender, assets);
        cash += assets;
        totalShares += shares;
        sharesOf[msg.sender] += shares;
        emit Deposited(msg.sender, assets, shares);
    }

    /// @notice Does not revert because a market is stale or closed. Those positions are marked at zero.
    function withdraw(uint256 shares) external returns (uint256 assets) {
        if (shares == 0 || shares > sharesOf[msg.sender]) revert Shares();
        uint256 nav = _nav(false);
        assets = shares * (nav + VIRTUAL_ASSETS) / (totalShares + VIRTUAL_SHARES);
        assets = assets * (10_000 - EXIT_FEE_BPS) / 10_000;
        if (assets > cash) revert Cash();
        sharesOf[msg.sender] -= shares;
        totalShares -= shares;
        cash -= assets;
        _push(msg.sender, assets);
        emit Withdrawn(msg.sender, assets, shares);
    }

    function withdrawTeamFees(address to) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        uint256 amount = teamFees;
        if (amount == 0) revert Amount();
        teamFees = 0;
        _push(to, amount);
        emit TeamFeesWithdrawn(to, amount);
    }

    function buy(uint256 id, bool yes, uint256 face) external {
        Market storage m = _open(id);
        if (!feed.tradingOpen()) revert Frozen();
        uint16 mid = feed.consume(id, yes ? 0 : 1, msg.sender);
        m.lastAt = uint64(block.timestamp);
        m.lastPx = mid;
        uint256 px = _sidePx(m, mid, face, yes, true);
        uint256 cost = _ceil(face * px, 10_000);
        if (cost == 0 || cost >= face || face > 1_000_000e6) revert Amount();
        uint256 fee = cost * (FEE_BPS + TEAM_FEE_BPS) / 10_000;
        uint256 vaultPays = face - cost;
        if (cash < vaultPays) revert Cash();
        _exposureRoom(m, yes, face);
        if (walletCap != 0 && spent[msg.sender] + cost > walletCap) revert Cap();
        _pull(msg.sender, cost + fee);
        spent[msg.sender] += cost;
        _creditFee(fee);
        cash -= vaultPays;
        m.lockedM += face;
        locked += face;
        if (yes) {
            yesOf[id][msg.sender] += face;
            m.vaultNo += face;
        } else {
            noOf[id][msg.sender] += face;
            m.vaultYes += face;
        }
        _track(id);
        emit Traded(id, msg.sender, yes, true, face, cost, uint16(px));
    }

    function sell(uint256 id, bool yes, uint256 face) external {
        Market storage m = _open(id);
        if (!feed.tradingOpen()) revert Frozen();
        if (face == 0 || face > 1_000_000e6) revert Amount();
        if (yes) {
            if (yesOf[id][msg.sender] < face) revert Amount();
        } else if (noOf[id][msg.sender] < face) {
            revert Amount();
        }
        uint16 mid = feed.consume(id, yes ? 0 : 1, msg.sender);
        m.lastAt = uint64(block.timestamp);
        m.lastPx = mid;
        uint256 px = _sidePx(m, mid, face, yes, false);
        uint256 gross = face * px / 10_000;
        uint256 fee = gross * (FEE_BPS + TEAM_FEE_BPS) / 10_000;
        if (gross <= fee) revert Amount();
        uint256 net = gross - fee;
        uint256 teamHalf = fee - fee / 2;
        uint256 payFromCash = routeTeamToVault ? net : net + teamHalf;
        bool merging = yes ? m.vaultNo >= face : m.vaultYes >= face;
        if (!merging && cash < payFromCash) revert Cash();
        if (merging && cash + face < payFromCash) revert Cash();
        _nextExposure(m, yes, face, merging);
        if (yes) yesOf[id][msg.sender] -= face;
        else noOf[id][msg.sender] -= face;
        if (merging) {
            if (yes) m.vaultNo -= face;
            else m.vaultYes -= face;
            m.lockedM -= face;
            locked -= face;
            cash += face;
        } else if (yes) {
            m.vaultYes += face;
        } else {
            m.vaultNo += face;
        }
        cash -= payFromCash;
        if (!routeTeamToVault) teamFees += teamHalf;
        vaultFeesAccrued += routeTeamToVault ? fee : fee / 2;
        if (spent[msg.sender] > gross) spent[msg.sender] -= gross;
        else spent[msg.sender] = 0;
        if (m.vaultYes == 0 && m.vaultNo == 0) _drop(id);
        else _track(id);
        _push(msg.sender, net);
        emit Traded(id, msg.sender, yes, false, face, gross, uint16(px));
    }

    function split(uint256 id, uint256 face) external {
        Market storage m = markets[id];
        if (m.closeTime == 0 || m.status != 0) revert Status();
        if (face == 0) revert Amount();
        _pull(msg.sender, face);
        m.lockedM += face;
        locked += face;
        yesOf[id][msg.sender] += face;
        noOf[id][msg.sender] += face;
        emit Split(id, msg.sender, face);
    }

    function merge(uint256 id, uint256 face) external {
        Market storage m = markets[id];
        if (m.status == 2) revert Status();
        if (yesOf[id][msg.sender] < face || noOf[id][msg.sender] < face) revert Amount();
        yesOf[id][msg.sender] -= face;
        noOf[id][msg.sender] -= face;
        m.lockedM -= face;
        locked -= face;
        _push(msg.sender, face);
        emit Merged(id, msg.sender, face);
    }

    function propose(uint256 id, uint8 winner, uint64 observedAt, uint256 nonce, bytes[] calldata sigs) external {
        Market storage m = markets[id];
        if (m.status == 2 || m.closeTime == 0 || block.timestamp < m.closeTime) revert Early();
        winner = feed.acceptResult(id, winner, observedAt, nonce, sigs);
        m.status = 1;
        m.winner = winner;
        m.proposeAt = uint64(block.timestamp);
        emit Proposed(id, winner);
    }

    function finalize(uint256 id) external {
        Market storage m = markets[id];
        if (m.status != 1 || block.timestamp < m.proposeAt + CHALLENGE) revert Early();
        uint256 pay = m.winner == 0 ? m.vaultYes : m.vaultNo;
        if (m.lockedM < pay) revert Cash();
        m.lockedM -= pay;
        locked -= pay;
        cash += pay;
        m.vaultYes = 0;
        m.vaultNo = 0;
        m.status = 2;
        _drop(id);
        emit Finalized(id, m.winner);
    }

    function redeem(uint256 id) external {
        Market storage m = markets[id];
        if (m.status != 2) revert Status();
        uint256 bal = m.winner == 0 ? yesOf[id][msg.sender] : noOf[id][msg.sender];
        if (bal == 0) revert Amount();
        if (m.winner == 0) yesOf[id][msg.sender] = 0;
        else noOf[id][msg.sender] = 0;
        // Losing side is wiped so it cannot be merged later.
        if (m.winner == 0) noOf[id][msg.sender] = 0;
        else yesOf[id][msg.sender] = 0;
        m.lockedM -= bal;
        locked -= bal;
        _push(msg.sender, bal);
        emit Redeemed(id, msg.sender, bal);
    }

    function navDeposit() external view returns (uint256) {
        return _nav(true);
    }

    function navWithdraw() external view returns (uint256) {
        return _nav(false);
    }

    function exposure(uint256 id) external view returns (uint256) {
        Market storage m = markets[id];
        return m.vaultYes > m.vaultNo ? m.vaultYes - m.vaultNo : m.vaultNo - m.vaultYes;
    }

    function _open(uint256 id) internal view returns (Market storage m) {
        m = markets[id];
        if (m.closeTime == 0 || m.status != 0) revert Status();
        if (block.timestamp + m.preClose >= m.closeTime) revert Closed();
    }

    function _sidePx(Market storage m, uint16 mid, uint256 face, bool yesSide, bool buying)
        internal
        view
        returns (uint256)
    {
        uint256 depth = _depth();
        if (depth == 0) revert Empty();
        int256 net = int256(m.vaultNo) - int256(m.vaultYes);
        int256 lean = int256(BAND) * net / int256(depth);
        if (lean > int256(BAND)) lean = int256(BAND);
        if (lean < -int256(BAND)) lean = -int256(BAND);
        int256 start = int256(uint256(mid)) + lean;
        int256 impact = int256(face * BAND / depth);
        bool liftYes = yesSide == buying;
        int256 end = liftYes ? start + impact : start - impact;
        int256 lo = int256(uint256(mid)) - int256(BAND);
        int256 hi = int256(uint256(mid)) + int256(BAND);
        if (end < lo || end > hi || start < lo || start > hi) revert Band();
        int256 avg = (start + end) / 2;
        if (avg < int256(uint256(MIN_TRADE_PX)) || avg > int256(uint256(MAX_TRADE_PX))) revert Band();
        return yesSide ? uint256(avg) : uint256(10_000 - avg);
    }

    function _creditFee(uint256 fee) internal {
        uint256 vaultHalf = fee / 2;
        uint256 teamHalf = fee - vaultHalf;
        cash += vaultHalf;
        if (routeTeamToVault) cash += teamHalf;
        else teamFees += teamHalf;
        vaultFeesAccrued += routeTeamToVault ? fee : vaultHalf;
    }

    function _nextExposure(Market storage m, bool yes, uint256 face, bool merging) internal view {
        uint256 nextYes = m.vaultYes;
        uint256 nextNo = m.vaultNo;
        if (merging) {
            if (yes) nextNo -= face;
            else nextYes -= face;
        } else if (yes) nextYes += face;
        else nextNo += face;
        uint256 exp = nextYes > nextNo ? nextYes - nextNo : nextNo - nextYes;
        if (exp > _depth()) revert Cap();
    }

    function _depth() internal view returns (uint256) {
        uint256 n = cash;
        return n / RISK_DIVISOR;
    }

    function _exposureRoom(Market storage m, bool yes, uint256 face) internal view {
        uint256 room = _depth();
        uint256 nextYes = m.vaultYes + (yes ? 0 : face);
        uint256 nextNo = m.vaultNo + (yes ? face : 0);
        uint256 exp = nextYes > nextNo ? nextYes - nextNo : nextNo - nextYes;
        if (exp > room) revert Cap();
    }

    function _nav(bool depositSide) internal view returns (uint256 value) {
        value = cash;
        uint256 n = active.length;
        for (uint256 i; i < n; i++) {
            Market storage m = markets[active[i]];
            if (m.vaultYes == 0 && m.vaultNo == 0) continue;
            if (m.status == 2) continue;
            bool fresh = m.lastAt != 0 && block.timestamp <= uint256(m.lastAt) + feed.MAX_AGE()
                && block.timestamp + m.preClose < m.closeTime && m.status == 0;
            if (!fresh) {
                if (depositSide) revert Stale();
                continue;
            }
            uint256 px = m.lastPx;
            if (depositSide) {
                uint256 yesPx = px + BAND > MAX_TRADE_PX ? MAX_TRADE_PX : px + BAND;
                uint256 noBase = 10_000 - px;
                uint256 noPx = noBase + BAND > MAX_TRADE_PX ? MAX_TRADE_PX : noBase + BAND;
                value += m.vaultYes * yesPx / 10_000 + m.vaultNo * noPx / 10_000;
            } else {
                uint256 yesPx = px > BAND ? px - BAND : 0;
                uint256 noBase = 10_000 - px;
                uint256 noPx = noBase > BAND ? noBase - BAND : 0;
                value += m.vaultYes * yesPx / 10_000 + m.vaultNo * noPx / 10_000;
            }
        }
    }

    function _ceil(uint256 a, uint256 b) internal pure returns (uint256) {
        return (a + b - 1) / b;
    }

    function _pull(address from, uint256 amount) internal {
        if (!quote.transferFrom(from, address(this), amount)) revert Amount();
    }

    function _push(address to, uint256 amount) internal {
        if (!quote.transfer(to, amount)) revert Amount();
    }

    function _track(uint256 id) internal {
        if (activePos[id] != 0) return;
        active.push(id);
        activePos[id] = active.length;
    }

    function _drop(uint256 id) internal {
        uint256 pos = activePos[id];
        if (pos == 0) return;
        uint256 last = active.length;
        if (pos != last) {
            uint256 moved = active[last - 1];
            active[pos - 1] = moved;
            activePos[moved] = pos;
        }
        active.pop();
        activePos[id] = 0;
    }
}
