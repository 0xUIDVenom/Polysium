// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolPrice} from "./PoolPrice.sol";

interface IQuoteRounds {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface IPoolView {
    function extsload(bytes32 slot) external view returns (bytes32);
}

/// @notice Multi-asset 5-minute up/down rounds. Bets are USDC. Settlement is permissionless.
/// The reference price is a time-weighted average of pool snapshots, never the latest spot.
/// Swap fees arrive through donate() and are paid to winners. There is no owner withdrawal.
contract Rounds {
    uint32 public constant ROUND = 5 minutes;
    uint32 public constant MIN_WINDOW = 5 minutes;
    uint32 public constant MAX_WINDOW = 10 minutes;
    uint32 public constant MIN_SPACING = 30;
    uint32 public constant MAX_GAP = 2 minutes;
    uint256 public constant MAX_KEEPER = 50_000;
    uint8 public constant CARD = 32;
    uint8 public constant OPEN = 0;
    uint8 public constant UP = 1;
    uint8 public constant DOWN = 2;
    uint8 public constant REFUND = 3;

    struct Asset {
        string symbol;
        bytes32 poolId;
        bool tokenIsCurrency0;
        uint8 tokenDecimals;
        uint8 quoteKind;
        bytes32 hypePoolId;
        uint32 window;
        uint256 walletCap;
        uint256 globalCap;
        uint128 minLiquidity;
        uint256 bonus;
        bool paused;
        bool exists;
    }

    struct Observation {
        uint32 timestamp;
        uint256 cumulative;
        uint256 spot;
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
    IPoolView public immutable poolManager;
    address public owner;
    bool public globalPause;

    mapping(bytes32 => Asset) public assets;
    bytes32[] public assetIds;
    mapping(bytes32 => Observation[32]) private _obs;
    mapping(bytes32 => uint8) public obsIndex;
    mapping(bytes32 => uint8) public obsCount;
    mapping(bytes32 => mapping(uint64 => Round)) public rounds;
    mapping(bytes32 => mapping(uint64 => mapping(address => uint256))) public upOf;
    mapping(bytes32 => mapping(uint64 => mapping(address => uint256))) public downOf;
    mapping(bytes32 => mapping(uint64 => mapping(address => bool))) public claimed;
    uint256 private _lock = 1;

    event AssetAdded(bytes32 indexed id, string symbol);
    event AssetPaused(bytes32 indexed id, bool paused);
    event Recorded(bytes32 indexed id, uint256 spot);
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

    constructor(address usdc_, address poolManager_) {
        if (usdc_ == address(0) || poolManager_ == address(0)) revert BadAmount();
        usdc = IQuoteRounds(usdc_);
        poolManager = IPoolView(poolManager_);
        owner = msg.sender;
    }

    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert BadAmount();
        owner = next;
    }

    function setGlobalPause(bool next) external onlyOwner {
        globalPause = next;
    }

    function addAsset(
        bytes32 id,
        string calldata symbol,
        bytes32 poolId,
        bool tokenIsCurrency0,
        uint8 tokenDecimals,
        uint8 quoteKind,
        bytes32 hypePoolId,
        uint32 window,
        uint256 walletCap,
        uint256 globalCap,
        uint128 minLiquidity
    ) external onlyOwner {
        if (assets[id].exists || walletCap == 0 || globalCap < walletCap) revert BadAmount();
        if (window < MIN_WINDOW || window > MAX_WINDOW) revert BadWindow();
        if (minLiquidity == 0) revert BadAmount();
        assets[id] = Asset({
            symbol: symbol,
            poolId: poolId,
            tokenIsCurrency0: tokenIsCurrency0,
            tokenDecimals: tokenDecimals,
            quoteKind: quoteKind,
            hypePoolId: hypePoolId,
            window: window,
            walletCap: walletCap,
            globalCap: globalCap,
            minLiquidity: minLiquidity,
            bonus: 0,
            paused: false,
            exists: true
        });
        assetIds.push(id);
        emit AssetAdded(id, symbol);
    }

    function setAssetPause(bytes32 id, bool next) external onlyOwner {
        if (!assets[id].exists) revert UnknownAsset();
        assets[id].paused = next;
        emit AssetPaused(id, next);
    }

    function assetCount() external view returns (uint256) {
        return assetIds.length;
    }

    /// @notice Anyone can snapshot the pool. Samples closer than 30 seconds are ignored.
    function record(bytes32 id) public {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        uint256 priceNow = _spot(asset);
        uint8 n = obsCount[id];
        uint32 nowT = uint32(block.timestamp);
        if (n == 0) {
            _obs[id][0] = Observation(nowT, 0, priceNow);
            obsCount[id] = 1;
            emit Recorded(id, priceNow);
            return;
        }
        uint8 lastI = obsIndex[id];
        Observation memory last = _obs[id][lastI];
        if (nowT < last.timestamp + MIN_SPACING) return;
        uint32 dt = nowT - last.timestamp;
        uint8 next = uint8((uint256(lastI) + 1) % CARD);
        _obs[id][next] = Observation(nowT, last.cumulative + last.spot * dt, priceNow);
        obsIndex[id] = next;
        if (n < CARD) obsCount[id] = n + 1;
        emit Recorded(id, priceNow);
    }

    function bet(bytes32 id, bool up, uint256 amount) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        if (globalPause || asset.paused) revert Paused();
        if (amount == 0) revert BadAmount();
        record(id);
        uint64 start = _currentStart();
        if (block.timestamp >= start + ROUND) revert RoundClosed();
        Round storage round = rounds[id][start];
        if (round.status != OPEN) revert AlreadySettled();
        if (round.start == 0) {
            (bool ok, uint256 price) = _consult(id, uint32(start), asset.window);
            if (!ok || price == 0) revert NotReady();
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

    /// @notice Permissionless. Pays a keeper at most 0.05 USDC from the pot, never from a fee wallet.
    function settle(bytes32 id, uint64 start) external nonReentrant {
        Asset storage asset = assets[id];
        if (!asset.exists) revert UnknownAsset();
        Round storage round = rounds[id][start];
        if (round.start == 0 || round.status != OPEN) revert AlreadySettled();
        if (block.timestamp < start + ROUND) revert TooEarly();
        record(id);
        if (round.up == 0 || round.down == 0) {
            round.status = REFUND;
            emit Settled(id, start, REFUND, 0, 0);
            return;
        }
        (bool ok, uint256 endPrice) = _consult(id, uint32(start + ROUND), asset.window);
        if (!ok || !_liquid(asset)) {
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

    /// @notice Swap fees land here. They are added to the next settled pot, not sent to a wallet.
    function donate(bytes32 id, uint256 amount) external nonReentrant {
        if (!assets[id].exists || amount == 0) revert BadAmount();
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert BadAmount();
        assets[id].bonus += amount;
        emit Donated(id, msg.sender, amount);
    }

    function currentStart() external view returns (uint64) {
        return _currentStart();
    }

    function spot(bytes32 id) external view returns (uint256) {
        return _spot(assets[id]);
    }

    function twap(bytes32 id) external view returns (bool ok, uint256 price) {
        Asset storage asset = assets[id];
        uint32 end = uint32(block.timestamp);
        return _consult(id, end, asset.window);
    }

    function _currentStart() internal view returns (uint64) {
        return uint64(block.timestamp) - uint64(block.timestamp % ROUND);
    }

    function _slot(bytes32 poolId) internal pure returns (bytes32) {
        return keccak256(abi.encode(poolId, uint256(6)));
    }

    function _sqrt(bytes32 poolId) internal view returns (uint160) {
        return uint160(uint256(poolManager.extsload(_slot(poolId))));
    }

    function _liquidity(bytes32 poolId) internal view returns (uint128) {
        return uint128(uint256(poolManager.extsload(bytes32(uint256(_slot(poolId)) + 3))));
    }

    function _liquid(Asset storage asset) internal view returns (bool) {
        return _liquidity(asset.poolId) >= asset.minLiquidity;
    }

    function _spot(Asset storage asset) internal view returns (uint256) {
        uint160 sqrtPrice = _sqrt(asset.poolId);
        if (sqrtPrice == 0) return 0;
        uint256 raw = asset.tokenIsCurrency0
            ? PoolPrice.quoteRawPerCurrency0(sqrtPrice, asset.tokenDecimals)
            : PoolPrice.quoteRawPerCurrency1(sqrtPrice, asset.tokenDecimals);
        if (asset.quoteKind == 0) return raw * 1e12;
        uint256 hypeUsd = PoolPrice.hypeUsdWad(_sqrt(asset.hypePoolId));
        return (raw * hypeUsd) / 1e18;
    }

    function _consult(bytes32 id, uint32 endTime, uint32 window) internal view returns (bool ok, uint256 price) {
        if (endTime < window || obsCount[id] == 0) return (false, 0);
        uint32 startTime = endTime - window;
        (bool okEnd, uint256 cumEnd) = _cumulativeAt(id, endTime);
        (bool okStart, uint256 cumStart) = _cumulativeAt(id, startTime);
        if (!okEnd || !okStart || cumEnd < cumStart) return (false, 0);
        return (true, (cumEnd - cumStart) / window);
    }

    function _cumulativeAt(bytes32 id, uint32 t) internal view returns (bool ok, uint256 cumulative) {
        uint8 n = obsCount[id];
        uint8 latest = obsIndex[id];
        bool found;
        Observation memory chosen;
        for (uint8 i; i < n; i++) {
            uint8 idx = latest >= i ? latest - i : uint8(CARD - (i - latest));
            Observation memory item = _obs[id][idx];
            if (item.timestamp != 0 && item.timestamp <= t) {
                if (!found || item.timestamp > chosen.timestamp) {
                    chosen = item;
                    found = true;
                }
            }
        }
        if (!found) return (false, 0);
        if (t - chosen.timestamp > MAX_GAP) return (false, 0);
        return (true, chosen.cumulative + chosen.spot * (t - chosen.timestamp));
    }
}
