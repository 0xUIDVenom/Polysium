// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource, PriceStatus} from "./IPriceSource.sol";
import {Ownable2Step} from "./Ownable2Step.sol";

interface IQuoteRounds {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Up/down rounds. Betting for lock L is [L-window, L). Both settle TWAPs start at L or later:
/// start is [L, L+window], end is [L+window, L+2*window]. A bet cannot land inside either window.
contract Rounds is Ownable2Step {
    uint32 public constant DELAY = 24 hours;
    uint32 public constant MIN_WINDOW = 5 minutes;
    uint32 public constant MAX_WINDOW = 10 minutes;
    uint256 public constant MAX_KEEPER = 50_000;
    uint32 public constant GRACE = 7 days;
    uint32 public constant STALE = 24 hours;
    /// @notice Bonus paid into one round, and only when each side has two wallets. The rest stays for a later round.
    uint256 public constant MAX_BONUS = 2_000_000;
    /// @notice Both sides must each hold at least this much before any bonus is paid.
    uint256 public constant MIN_BET = 1_000_000;
    /// @notice Launch size. Raising a cap waits 24 hours and does not need a new deploy.
    /// @dev The safe cap depends on DEX TWAP liquidity, not on the house pool.
    uint256 public constant LAUNCH_WALLET = 2_000_000;
    uint256 public constant LAUNCH_ROUND = 8_000_000;
    /// @notice Immutable ceiling. $5 per wallet and $12 per round.
    /// @dev The safe cap depends on DEX TWAP liquidity, not on the house pool.
    uint256 public constant HARD_MAX_WALLET = 5_000_000;
    uint256 public constant HARD_MAX_ROUND = 12_000_000;
    /// @notice 3% at launch. The timelock can move it. It cannot pass 5%.
    uint16 public constant MAX_FEE_BPS = 500;
    uint16 public feeBps = 300;
    uint8 public constant OPEN = 0;
    uint8 public constant UP = 1;
    uint8 public constant DOWN = 2;
    uint8 public constant REFUND = 3;

    struct Asset {
        string symbol;
        address source;
        uint32 window;
        uint16 minMoveBps;
        uint256 walletCap;
        uint256 globalCap;
        uint256 bonus;
        bool paused;
        bool exists;
    }

    struct Round {
        uint64 lock;
        uint256 up;
        uint256 down;
        uint256 startPrice;
        uint256 endPrice;
        uint256 payoutPot;
        uint8 status;
        uint8 sourceKind;
        uint16 minMoveBps;
        bool frozen;
        bool exists;
        address priceSource;
        uint8 priceStatus;
        uint16 openedFee;
        uint32 upWallets;
        uint32 downWallets;
        bytes params;
    }

    struct Pending {
        uint64 readyAt;
        bytes32 tag;
        bytes payload;
        bool exists;
    }

    IQuoteRounds public immutable usdc;
    address public immutable reserve;
    bool public globalPause;

    mapping(bytes32 => Asset) public assets;
    bytes32[] public assetIds;
    mapping(bytes32 => mapping(uint64 => Round)) public rounds;
    mapping(bytes32 => mapping(uint64 => mapping(address => uint256))) public upOf;
    mapping(bytes32 => mapping(uint64 => mapping(address => uint256))) public downOf;
    mapping(bytes32 => mapping(uint64 => mapping(address => bool))) public claimed;
    mapping(bytes32 => Pending) private _pending;
    uint256 private _lockGuard = 1;

    event AssetAdded(bytes32 indexed id, string symbol, address source);
    event AssetPaused(bytes32 indexed id, bool paused);
    event Bet(bytes32 indexed id, uint64 lock, address indexed user, bool up, uint256 amount);
    event Snapshotted(bytes32 indexed id, uint64 lock, uint256 startPrice, uint256 endPrice, uint8 priceStatus);
    event Settled(bytes32 indexed id, uint64 lock, uint8 status, uint256 endPrice, uint256 keeperReward);
    event Claimed(bytes32 indexed id, uint64 lock, address indexed user, uint256 amount);
    event Donated(bytes32 indexed id, address indexed from, uint256 amount);
    event ActionQueued(bytes32 indexed id, bytes32 indexed tag, uint64 readyAt);
    event ActionExecuted(bytes32 indexed id, bytes32 indexed tag);
    event ActionCancelled(bytes32 indexed id, bytes32 indexed tag);
    event FeePaid(bytes32 indexed id, uint64 lock, uint256 amount);

    error UnknownAsset();
    error Paused();
    error BadWindow();
    error BadAmount();
    error CapExceeded();
    error RoundClosed();
    error NotReady();
    error AlreadySettled();
    error TooEarly();
    error NothingToClaim();
    error Reentrancy();
    error NoPrice();
    error Timelocked();

    bytes32 internal constant TAG_SOURCE = keccak256("setSource");
    bytes32 internal constant TAG_CAPS = keccak256("setCaps");
    bytes32 internal constant TAG_FEE = keccak256("setFee");

    modifier nonReentrant() {
        if (_lockGuard != 1) revert Reentrancy();
        _lockGuard = 2;
        _;
        _lockGuard = 1;
    }

    constructor(address usdc_, address reserve_) {
        if (usdc_ == address(0) || reserve_ == address(0)) revert BadAmount();
        usdc = IQuoteRounds(usdc_);
        reserve = reserve_;
    }

    function setGlobalPause(bool next) external onlyOwner {
        globalPause = next;
    }

    function addAsset(
        bytes32 id,
        string calldata symbol,
        address source,
        uint32 window,
        uint16 minMoveBps,
        uint256 walletCap,
        uint256 globalCap
    ) external onlyOwner {
        if (assets[id].exists || source == address(0) || minMoveBps == 0 || minMoveBps > 100) revert BadAmount();
        if (window < MIN_WINDOW || window > MAX_WINDOW) revert BadWindow();
        _checkLaunch(walletCap, globalCap);
        assets[id] = Asset({
            symbol: symbol,
            source: source,
            window: window,
            minMoveBps: minMoveBps,
            walletCap: walletCap,
            globalCap: globalCap,
            bonus: 0,
            paused: false,
            exists: true
        });
        assetIds.push(id);
        emit AssetAdded(id, symbol, source);
    }

    function queueSetSource(bytes32 id, address source) external onlyOwner {
        if (!assets[id].exists || source == address(0)) revert BadAmount();
        bytes32 op = keccak256(abi.encode(TAG_SOURCE, id));
        _queue(op, TAG_SOURCE, abi.encode(source));
    }

    function executeSetSource(bytes32 id) external {
        bytes32 op = keccak256(abi.encode(TAG_SOURCE, id));
        Pending memory pending = _take(op, TAG_SOURCE);
        address source = abi.decode(pending.payload, (address));
        assets[id].source = source;
    }

    /// @notice Decreases apply now. An increase waits 24 hours and stops at the hard ceiling.
    /// @dev The safe level is the DEX TWAP liquidity, not the house pool.
    function setCaps(bytes32 id, uint256 walletCap, uint256 globalCap) external onlyOwner {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        _checkHard(walletCap, globalCap);
        if (walletCap > asset.walletCap || globalCap > asset.globalCap) revert Timelocked();
        asset.walletCap = walletCap;
        asset.globalCap = globalCap;
    }

    function queueSetCaps(bytes32 id, uint256 walletCap, uint256 globalCap) external onlyOwner {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        _checkHard(walletCap, globalCap);
        if (walletCap <= asset.walletCap && globalCap <= asset.globalCap) revert BadAmount();
        bytes32 op = keccak256(abi.encode(TAG_CAPS, id));
        _queue(op, TAG_CAPS, abi.encode(walletCap, globalCap));
    }

    function executeSetCaps(bytes32 id) external {
        bytes32 op = keccak256(abi.encode(TAG_CAPS, id));
        Pending memory pending = _take(op, TAG_CAPS);
        (uint256 walletCap, uint256 globalCap) = abi.decode(pending.payload, (uint256, uint256));
        _checkHard(walletCap, globalCap);
        assets[id].walletCap = walletCap;
        assets[id].globalCap = globalCap;
    }

    function pendingCaps(bytes32 id) external view returns (uint64 readyAt, uint256 walletCap, uint256 globalCap, bool pending) {
        Pending memory item = _pending[keccak256(abi.encode(TAG_CAPS, id))];
        if (!item.exists) return (0, 0, 0, false);
        (walletCap, globalCap) = abi.decode(item.payload, (uint256, uint256));
        return (item.readyAt, walletCap, globalCap, true);
    }

    function queueSetFee(uint16 next) external onlyOwner {
        if (next > MAX_FEE_BPS) revert BadAmount();
        _queue(TAG_FEE, TAG_FEE, abi.encode(next));
    }

    function executeSetFee() external {
        uint16 next = abi.decode(_take(TAG_FEE, TAG_FEE).payload, (uint16));
        if (next > MAX_FEE_BPS) revert BadAmount();
        feeBps = next;
    }

    function cancel(bytes32 op) external onlyOwner {
        Pending memory item = _pending[op];
        if (!item.exists) revert Timelocked();
        delete _pending[op];
        emit ActionCancelled(op, item.tag);
    }

    function setAssetPause(bytes32 id, bool next) external onlyOwner {
        if (!assets[id].exists) revert UnknownAsset();
        assets[id].paused = next;
        emit AssetPaused(id, next);
    }

    function assetCount() external view returns (uint256) {
        return assetIds.length;
    }

    function nextLock(bytes32 id) external view returns (uint64) {
        if (!assets[id].exists) revert UnknownAsset();
        return _nextLock(assets[id].window);
    }

    function roundWindows(bytes32 id, uint64 lock) external view returns (uint64 betCutoff, uint64 startWindow, uint64 endWindow) {
        if (!assets[id].exists) revert UnknownAsset();
        uint32 window = assets[id].window;
        return (lock, lock, lock + window);
    }

    function canBet(bytes32 id, uint64 lock) external view returns (bool) {
        Asset storage asset = assets[id];
        if (!asset.exists || asset.paused || globalPause) return false;
        if (block.timestamp >= lock) return false;
        return lock == _nextLock(asset.window);
    }

    function roundResult(bytes32 id, uint64 lock)
        external
        view
        returns (uint64, uint256 up, uint256 down, uint256 startPrice, uint256 endPrice, uint256 payoutPot, uint8 status)
    {
        Round storage round = rounds[id][lock];
        return (round.lock, round.up, round.down, round.startPrice, round.endPrice, round.payoutPot, round.status);
    }

    function bet(bytes32 id, uint64 lock, bool up, uint256 amount, bytes calldata) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        if (globalPause || asset.paused) revert Paused();
        if (amount == 0) revert BadAmount();
        if (lock != _nextLock(asset.window) || block.timestamp >= lock) revert RoundClosed();
        Round storage round = rounds[id][lock];
        if (round.status != OPEN) revert AlreadySettled();
        if (!round.exists) {
            round.exists = true;
            round.lock = lock;
            round.minMoveBps = asset.minMoveBps;
            round.openedFee = feeBps;
            round.priceSource = asset.source;
            round.sourceKind = IPriceSource(asset.source).kind();
            round.params = IPriceSource(asset.source).snapshot(id);
        }
        uint256 side = up ? upOf[id][lock][msg.sender] : downOf[id][lock][msg.sender];
        if (side == 0) {
            if (up) round.upWallets += 1;
            else round.downWallets += 1;
        }
        if (side + amount > asset.walletCap) revert CapExceeded();
        if (round.up + round.down + amount > asset.globalCap) revert CapExceeded();
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert BadAmount();
        if (up) {
            upOf[id][lock][msg.sender] = side + amount;
            round.up += amount;
        } else {
            downOf[id][lock][msg.sender] = side + amount;
            round.down += amount;
        }
        emit Bet(id, lock, msg.sender, up, amount);
    }

    /// @notice Freezes the start and end windows. Callable as soon as the end window finishes.
    function snapshotEnd(bytes32 id, uint64 lock, bytes calldata data) external nonReentrant {
        _freeze(id, lock, data);
    }

    function settle(bytes32 id, uint64 lock, bytes calldata data) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        Round storage round = rounds[id][lock];
        if (!round.exists || round.status != OPEN) revert AlreadySettled();
        bool paused = globalPause || asset.paused;
        if (round.up == 0 || round.down == 0 || paused) {
            if (block.timestamp < lock) revert TooEarly();
            _refund(id, lock);
            return;
        }
        if (block.timestamp < uint256(lock) + uint256(asset.window) * 2) revert TooEarly();
        _freeze(id, lock, data);
        uint8 outcome = REFUND;
        if (round.priceStatus == PriceStatus.OK) {
            if (round.endPrice == round.startPrice || _bps(round.startPrice, round.endPrice) < round.minMoveBps) {
                outcome = REFUND;
            } else {
                outcome = round.endPrice > round.startPrice ? UP : DOWN;
            }
        }
        if (outcome == REFUND) {
            _refund(id, lock);
            return;
        }
        uint256 bonusUsed;
        if (round.upWallets >= 2 && round.downWallets >= 2 && round.up >= MIN_BET && round.down >= MIN_BET && asset.bonus != 0) {
            bonusUsed = asset.bonus > MAX_BONUS ? MAX_BONUS : asset.bonus;
            asset.bonus -= bonusUsed;
        }
        uint256 pot = round.up + round.down + bonusUsed;
        uint256 fee = (pot * round.openedFee) / 10_000;
        uint256 remaining = pot - fee;
        uint256 reward = remaining / 100;
        if (reward > MAX_KEEPER) reward = MAX_KEEPER;
        if (reward > 0) remaining -= reward;
        round.payoutPot = remaining;
        round.status = outcome;
        emit Settled(id, lock, outcome, round.endPrice, reward);
        if (fee > 0) {
            emit FeePaid(id, lock, fee);
            if (!usdc.transfer(reserve, fee)) revert BadAmount();
        }
        if (reward > 0 && !usdc.transfer(msg.sender, reward)) revert BadAmount();
    }

    /// @notice Anyone can refund a round that is still open 24 hours after its end. No fee is charged.
    function refundStale(bytes32 id, uint64 lock) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        Round storage round = rounds[id][lock];
        if (!round.exists || round.status != OPEN) revert AlreadySettled();
        uint256 end = uint256(lock) + uint256(asset.window) * 2;
        if (block.timestamp < end + STALE) revert TooEarly();
        _refund(id, lock);
    }

    function claim(bytes32 id, uint64 lock) external nonReentrant {
        Round storage round = rounds[id][lock];
        if (claimed[id][lock][msg.sender]) revert NothingToClaim();
        uint256 stake = upOf[id][lock][msg.sender] + downOf[id][lock][msg.sender];
        if (stake == 0 || round.status == OPEN) revert NothingToClaim();
        uint256 payout;
        if (round.status == REFUND) {
            payout = stake;
        } else {
            bool won = (round.status == UP && upOf[id][lock][msg.sender] > 0)
                || (round.status == DOWN && downOf[id][lock][msg.sender] > 0);
            if (!won) {
                claimed[id][lock][msg.sender] = true;
                emit Claimed(id, lock, msg.sender, 0);
                return;
            }
            uint256 winning = round.status == UP ? round.up : round.down;
            uint256 winningStake = round.status == UP ? upOf[id][lock][msg.sender] : downOf[id][lock][msg.sender];
            payout = (round.payoutPot * winningStake) / winning;
        }
        claimed[id][lock][msg.sender] = true;
        if (payout > 0 && !usdc.transfer(msg.sender, payout)) revert BadAmount();
        emit Claimed(id, lock, msg.sender, payout);
    }

    function donate(bytes32 id, uint256 amount) external nonReentrant {
        if (!assets[id].exists || amount == 0) revert BadAmount();
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert BadAmount();
        assets[id].bonus += amount;
        emit Donated(id, msg.sender, amount);
    }

    function _refund(bytes32 id, uint64 lock) internal {
        rounds[id][lock].status = REFUND;
        emit Settled(id, lock, REFUND, 0, 0);
    }

    function _freeze(bytes32 id, uint64 lock, bytes calldata data) internal {
        Round storage round = rounds[id][lock];
        if (!round.exists || round.status != OPEN) revert AlreadySettled();
        if (round.frozen) return;
        uint32 window = assets[id].window;
        if (block.timestamp < uint256(lock) + uint256(window) * 2) revert TooEarly();
        (bool ok, uint8 status, uint256 startPrice, uint256 endPrice) = _quote(round, id, lock, window, data);
        if (!ok || status == PriceStatus.RETRY || (round.sourceKind == 2 && status != PriceStatus.OK)) revert NoPrice();
        round.startPrice = startPrice;
        round.endPrice = endPrice;
        round.priceStatus = status == PriceStatus.OK ? PriceStatus.OK : PriceStatus.REFUND;
        round.frozen = true;
        emit Snapshotted(id, lock, startPrice, endPrice, round.priceStatus);
    }

    function _quote(Round storage round, bytes32 id, uint64 lock, uint32 window, bytes calldata data)
        internal
        view
        returns (bool ok, uint8 status, uint256 startPrice, uint256 endPrice)
    {
        try IPriceSource(round.priceSource).quote(round.params, id, uint32(lock), window, data) returns (
            uint8 got, uint256 startP, uint256 endP
        ) {
            return (true, got, startP, endP);
        } catch {
            if (round.sourceKind == 2) return (false, PriceStatus.RETRY, 0, 0);
            return (true, PriceStatus.REFUND, 0, 0);
        }
    }

    function _queue(bytes32 op, bytes32 tag, bytes memory payload) internal {
        _pending[op] = Pending(uint64(block.timestamp + DELAY), tag, payload, true);
        emit ActionQueued(op, tag, uint64(block.timestamp + DELAY));
    }

    function _take(bytes32 op, bytes32 tag) internal returns (Pending memory pending) {
        pending = _pending[op];
        if (!pending.exists || block.timestamp < pending.readyAt) revert Timelocked();
        if (block.timestamp > uint256(pending.readyAt) + GRACE) revert Timelocked();
        delete _pending[op];
        emit ActionExecuted(op, tag);
    }

    function _checkLaunch(uint256 walletCap, uint256 globalCap) internal pure {
        if (walletCap == 0 || walletCap > LAUNCH_WALLET || globalCap < walletCap || globalCap > LAUNCH_ROUND) revert CapExceeded();
    }

    /// @dev The safe cap depends on DEX TWAP liquidity, not on the house pool.
    function _checkHard(uint256 walletCap, uint256 globalCap) internal pure {
        if (walletCap == 0 || walletCap > HARD_MAX_WALLET || globalCap < walletCap || globalCap > HARD_MAX_ROUND) revert CapExceeded();
    }

    function _nextLock(uint32 window) internal view returns (uint64) {
        uint64 t = uint64(block.timestamp);
        uint64 mod = t % window;
        if (mod == 0) return t + window;
        return t + (window - mod);
    }

    function _bps(uint256 startP, uint256 endP) internal pure returns (uint256) {
        if (startP == 0 || endP == startP) return 0;
        uint256 diff = endP > startP ? endP - startP : startP - endP;
        return (diff * 10_000) / startP;
    }
}
