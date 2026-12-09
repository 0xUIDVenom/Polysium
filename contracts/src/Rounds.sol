// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource} from "./IPriceSource.sol";

interface IQuoteRounds {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Multi-asset 5-minute up/down rounds. Bets are USDC. Settlement is permissionless.
/// Each asset points at an owner-set price source. The first source is a two-pool average.
/// There is no owner withdrawal.
contract Rounds {
    uint32 public constant ROUND = 5 minutes;
    /// @notice Bets close this long before the window ends. On Elysium that is hundreds of blocks.
    uint32 public constant TAIL = 60;
    uint32 public constant MIN_WINDOW = 5 minutes;
    uint32 public constant MAX_WINDOW = 10 minutes;
    uint256 public constant MAX_KEEPER = 50_000;
    uint8 public constant OPEN = 0;
    uint8 public constant UP = 1;
    uint8 public constant DOWN = 2;
    uint8 public constant REFUND = 3;

    struct Asset {
        string symbol;
        address source;
        uint32 window;
        uint256 walletCap;
        uint256 globalCap;
        uint256 bonus;
        bool paused;
        bool exists;
    }

    struct Round {
        uint64 start;
        uint256 up;
        uint256 down;
        uint256 startPrice;
        uint256 payoutPot;
        uint8 status;
    }

    IQuoteRounds public immutable usdc;
    address public owner;
    bool public globalPause;

    mapping(bytes32 => Asset) public assets;
    bytes32[] public assetIds;
    mapping(bytes32 => mapping(uint64 => Round)) public rounds;
    mapping(bytes32 => mapping(uint64 => mapping(address => uint256))) public upOf;
    mapping(bytes32 => mapping(uint64 => mapping(address => uint256))) public downOf;
    mapping(bytes32 => mapping(uint64 => mapping(address => bool))) public claimed;
    uint256 private _lock = 1;

    event AssetAdded(bytes32 indexed id, string symbol, address source);
    event SourceSet(bytes32 indexed id, address source);
    event AssetPaused(bytes32 indexed id, bool paused);
    event Bet(bytes32 indexed id, uint64 start, address indexed user, bool up, uint256 amount);
    event Settled(bytes32 indexed id, uint64 start, uint8 status, uint256 endPrice, uint256 keeperReward);
    event Claimed(bytes32 indexed id, uint64 start, address indexed user, uint256 amount);
    event Donated(bytes32 indexed id, address indexed from, uint256 amount);

    error NotOwner();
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

    constructor(address usdc_) {
        if (usdc_ == address(0)) revert BadAmount();
        usdc = IQuoteRounds(usdc_);
        owner = msg.sender;
    }

    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert BadAmount();
        owner = next;
    }

    function setGlobalPause(bool next) external onlyOwner {
        globalPause = next;
    }

    function addAsset(bytes32 id, string calldata symbol, address source, uint32 window, uint256 walletCap, uint256 globalCap)
        external
        onlyOwner
    {
        if (assets[id].exists || source == address(0) || walletCap == 0 || globalCap < walletCap) revert BadAmount();
        if (window < MIN_WINDOW || window > MAX_WINDOW) revert BadWindow();
        assets[id] = Asset({
            symbol: symbol,
            source: source,
            window: window,
            walletCap: walletCap,
            globalCap: globalCap,
            bonus: 0,
            paused: false,
            exists: true
        });
        assetIds.push(id);
        emit AssetAdded(id, symbol, source);
    }

    function setSource(bytes32 id, address source) external onlyOwner {
        if (!assets[id].exists || source == address(0)) revert BadAmount();
        assets[id].source = source;
        emit SourceSet(id, source);
    }

    function setAssetPause(bytes32 id, bool next) external onlyOwner {
        if (!assets[id].exists) revert UnknownAsset();
        assets[id].paused = next;
        emit AssetPaused(id, next);
    }

    function assetCount() external view returns (uint256) {
        return assetIds.length;
    }

    function bet(bytes32 id, bool up, uint256 amount, bytes calldata data) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        if (globalPause || asset.paused) revert Paused();
        if (amount == 0) revert BadAmount();
        uint64 start = _currentStart();
        if (block.timestamp + TAIL >= start + ROUND) revert RoundClosed();
        Round storage round = rounds[id][start];
        if (round.status != OPEN) revert AlreadySettled();
        if (round.start == 0) {
            (bool ok, uint256 price) = _price(asset.source, id, uint32(start), asset.window, data);
            if (!ok) revert NotReady();
            round.start = start;
            round.startPrice = price;
        }
        uint256 side = up ? upOf[id][start][msg.sender] : downOf[id][start][msg.sender];
        if (side + amount > asset.walletCap) revert CapExceeded();
        if (round.up + round.down + amount > asset.globalCap) revert CapExceeded();
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert BadAmount();
        if (up) {
            upOf[id][start][msg.sender] = side + amount;
            round.up += amount;
        } else {
            downOf[id][start][msg.sender] = side + amount;
            round.down += amount;
        }
        emit Bet(id, start, msg.sender, up, amount);
    }

    /// @notice Permissionless. Pays the caller at most 0.05 USDC from a settled pot.
    function settle(bytes32 id, uint64 start, bytes calldata data) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        Round storage round = rounds[id][start];
        if (round.start == 0 || round.status != OPEN) revert AlreadySettled();
        if (block.timestamp < start + ROUND) revert TooEarly();
        if (round.up == 0 || round.down == 0) {
            round.status = REFUND;
            emit Settled(id, start, REFUND, 0, 0);
            return;
        }
        (bool ok, uint256 endPrice) = _price(asset.source, id, uint32(start + ROUND), asset.window, data);
        if (!ok) {
            round.status = REFUND;
            emit Settled(id, start, REFUND, 0, 0);
            return;
        }
        uint256 pot = round.up + round.down + asset.bonus;
        asset.bonus = 0;
        uint256 reward = pot / 100;
        if (reward > MAX_KEEPER) reward = MAX_KEEPER;
        if (reward > 0) {
            pot -= reward;
            if (!usdc.transfer(msg.sender, reward)) revert BadAmount();
        }
        round.payoutPot = pot;
        round.status = endPrice >= round.startPrice ? UP : DOWN;
        emit Settled(id, start, round.status, endPrice, reward);
    }

    function claim(bytes32 id, uint64 start) external nonReentrant {
        Round storage round = rounds[id][start];
        if (claimed[id][start][msg.sender]) revert NothingToClaim();
        uint256 stake = upOf[id][start][msg.sender] + downOf[id][start][msg.sender];
        if (stake == 0 || round.status == OPEN) revert NothingToClaim();
        uint256 payout;
        if (round.status == REFUND) {
            payout = stake;
        } else {
            bool won = (round.status == UP && upOf[id][start][msg.sender] > 0)
                || (round.status == DOWN && downOf[id][start][msg.sender] > 0);
            if (!won) {
                claimed[id][start][msg.sender] = true;
                emit Claimed(id, start, msg.sender, 0);
                return;
            }
            uint256 winning = round.status == UP ? round.up : round.down;
            uint256 winningStake = round.status == UP ? upOf[id][start][msg.sender] : downOf[id][start][msg.sender];
            payout = (round.payoutPot * winningStake) / winning;
        }
        claimed[id][start][msg.sender] = true;
        if (payout > 0 && !usdc.transfer(msg.sender, payout)) revert BadAmount();
        emit Claimed(id, start, msg.sender, payout);
    }

    /// @notice Extra USDC for the next pot that settles to Up or Down. A refund leaves it here.
    function donate(bytes32 id, uint256 amount) external nonReentrant {
        if (!assets[id].exists || amount == 0) revert BadAmount();
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert BadAmount();
        assets[id].bonus += amount;
        emit Donated(id, msg.sender, amount);
    }

    function currentStart() external view returns (uint64) {
        return _currentStart();
    }

    function twap(bytes32 id) external view returns (bool ok, uint256 price) {
        Asset storage asset = assets[id];
        if (!asset.exists) return (false, 0);
        return _price(asset.source, id, uint32(block.timestamp), asset.window, "");
    }

    function _currentStart() internal view returns (uint64) {
        return uint64(block.timestamp) - uint64(block.timestamp % ROUND);
    }

    function _price(address source, bytes32 id, uint32 endTime, uint32 window, bytes memory data)
        internal
        view
        returns (bool ok, uint256 price)
    {
        try IPriceSource(source).consult(id, endTime, window, data) returns (bool got, uint256 value) {
            return (got && value > 0, value);
        } catch {
            return (false, 0);
        }
    }
}
