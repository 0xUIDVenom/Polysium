// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource, PriceStatus} from "./IPriceSource.sol";
import {MulDiv} from "./MulDiv.sol";
import {Ownable2Step} from "./Ownable2Step.sol";
import {PoolPrice} from "./PoolPrice.sol";
import {TickMath} from "./TickMath.sol";

interface IClPool {
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);
}

/// @notice Two-pool observe() average. A missing pool, a disagreement, or thin in-range
/// liquidity over either measured window makes the quote a refund. Spot liquidity is not read.
contract ClTwapSource is IPriceSource, Ownable2Step {
    uint32 public constant DELAY = 24 hours;
    uint32 public constant GRACE = 7 days;
    uint16 public constant MAX_DEVIATION_BPS = 200;
    uint8 public constant KIND = 1;

    struct Feed {
        address poolA;
        address poolB;
        bool tokenIsToken1;
        uint8 tokenDecimals;
        uint8 quoteDecimals;
        uint16 maxDeviationBps;
        uint16 minMoveBps;
        uint128 minLiquidity;
        bool exists;
    }

    struct Pending {
        uint64 readyAt;
        bytes32 tag;
        bytes payload;
        bool exists;
    }

    mapping(bytes32 => Feed) public feeds;
    mapping(bytes32 => Pending) private _pending;

    event FeedSet(bytes32 indexed assetId, address poolA, address poolB, uint16 maxDeviationBps, uint16 minMoveBps);
    event ActionQueued(bytes32 indexed id, bytes32 indexed tag, uint64 readyAt);
    event ActionExecuted(bytes32 indexed id, bytes32 indexed tag);
    event ActionCancelled(bytes32 indexed id, bytes32 indexed tag);

    error BadFeed();
    error Timelocked();

    bytes32 internal constant TAG_FEED = keccak256("setFeed");

    function kind() external pure returns (uint8) {
        return KIND;
    }

    /// @notice The first feed for an asset is immediate. A replacement waits 24 hours.
    function setFeed(
        bytes32 assetId,
        address poolA,
        address poolB,
        bool tokenIsToken1,
        uint8 tokenDecimals,
        uint8 quoteDecimals,
        uint16 maxDeviationBps,
        uint16 minMoveBps,
        uint128 minLiquidity
    ) external onlyOwner {
        Feed memory feed = _check(poolA, poolB, tokenIsToken1, tokenDecimals, quoteDecimals, maxDeviationBps, minMoveBps, minLiquidity);
        if (feeds[assetId].exists) revert BadFeed();
        feeds[assetId] = feed;
        emit FeedSet(assetId, poolA, poolB, maxDeviationBps, minMoveBps);
    }

    function queueSetFeed(
        bytes32 assetId,
        address poolA,
        address poolB,
        bool tokenIsToken1,
        uint8 tokenDecimals,
        uint8 quoteDecimals,
        uint16 maxDeviationBps,
        uint16 minMoveBps,
        uint128 minLiquidity
    ) external onlyOwner {
        if (!feeds[assetId].exists) revert BadFeed();
        Feed memory feed = _check(poolA, poolB, tokenIsToken1, tokenDecimals, quoteDecimals, maxDeviationBps, minMoveBps, minLiquidity);
        bytes32 id = keccak256(abi.encode(TAG_FEED, assetId));
        _pending[id] = Pending(uint64(block.timestamp + DELAY), TAG_FEED, abi.encode(feed), true);
        emit ActionQueued(id, TAG_FEED, uint64(block.timestamp + DELAY));
    }

    function executeSetFeed(bytes32 assetId) external {
        bytes32 id = keccak256(abi.encode(TAG_FEED, assetId));
        Pending memory pending = _pending[id];
        if (!pending.exists || block.timestamp < pending.readyAt) revert Timelocked();
        if (block.timestamp > uint256(pending.readyAt) + GRACE) revert Timelocked();
        delete _pending[id];
        Feed memory feed = abi.decode(pending.payload, (Feed));
        feeds[assetId] = feed;
        emit ActionExecuted(id, TAG_FEED);
        emit FeedSet(assetId, feed.poolA, feed.poolB, feed.maxDeviationBps, feed.minMoveBps);
    }

    function cancel(bytes32 id) external onlyOwner {
        Pending memory item = _pending[id];
        if (!item.exists) revert Timelocked();
        delete _pending[id];
        emit ActionCancelled(id, item.tag);
    }

    function snapshot(bytes32 assetId) external view returns (bytes memory) {
        Feed memory feed = feeds[assetId];
        if (!feed.exists) revert BadFeed();
        return abi.encode(feed);
    }

    /// @dev start window is [lock, lock+window]. end window is [lock+window, lock+2*window].
    function quote(bytes memory params, bytes32, uint32 lock, uint32 window, bytes calldata)
        external
        view
        returns (uint8 status, uint256 startPrice, uint256 endPrice)
    {
        Feed memory feed = abi.decode(params, (Feed));
        if (!feed.exists || window == 0 || block.timestamp < uint256(lock) + uint256(window) * 2) return (PriceStatus.REFUND, 0, 0);
        (bool okAs, uint256 startA, uint256 liqAs) = _window(feed, feed.poolA, lock + window, window);
        (bool okAe, uint256 endA, uint256 liqAe) = _window(feed, feed.poolA, lock + 2 * window, window);
        (bool okBs, uint256 startB, uint256 liqBs) = _window(feed, feed.poolB, lock + window, window);
        (bool okBe, uint256 endB, uint256 liqBe) = _window(feed, feed.poolB, lock + 2 * window, window);
        if (!okAs || !okAe || !okBs || !okBe) return (PriceStatus.REFUND, 0, 0);
        uint256 wA = liqAs < liqAe ? liqAs : liqAe;
        uint256 wB = liqBs < liqBe ? liqBs : liqBe;
        if (wA < feed.minLiquidity || wB < feed.minLiquidity) return (PriceStatus.REFUND, 0, 0);
        if (!_close(startA, startB, feed.maxDeviationBps) || !_close(endA, endB, feed.maxDeviationBps)) return (PriceStatus.REFUND, 0, 0);
        if (!_agree(startA, endA, startB, endB, feed.minMoveBps)) return (PriceStatus.REFUND, 0, 0);
        startPrice = MulDiv.mulDiv(startA, wA, wA + wB) + MulDiv.mulDiv(startB, wB, wA + wB);
        endPrice = MulDiv.mulDiv(endA, wA, wA + wB) + MulDiv.mulDiv(endB, wB, wA + wB);
        if (startPrice == 0 || endPrice == 0) return (PriceStatus.REFUND, 0, 0);
        return (PriceStatus.OK, startPrice, endPrice);
    }

    function _check(
        address poolA,
        address poolB,
        bool tokenIsToken1,
        uint8 tokenDecimals,
        uint8 quoteDecimals,
        uint16 maxDeviationBps,
        uint16 minMoveBps,
        uint128 minLiquidity
    ) internal pure returns (Feed memory) {
        if (poolA == address(0) || poolB == address(0) || poolA == poolB) revert BadFeed();
        if (tokenDecimals > 18 || quoteDecimals > 18) revert BadFeed();
        if (maxDeviationBps == 0 || maxDeviationBps > MAX_DEVIATION_BPS) revert BadFeed();
        if (minMoveBps == 0 || minMoveBps > 100) revert BadFeed();
        if (minLiquidity == 0) revert BadFeed();
        return Feed(poolA, poolB, tokenIsToken1, tokenDecimals, quoteDecimals, maxDeviationBps, minMoveBps, minLiquidity, true);
    }

    function _window(Feed memory feed, address pool, uint32 endTime, uint32 window)
        internal
        view
        returns (bool ok, uint256 price, uint256 harmonic)
    {
        if (block.timestamp < endTime) return (false, 0, 0);
        uint32 agoEnd = uint32(block.timestamp - endTime);
        if (uint256(agoEnd) + window > type(uint32).max) return (false, 0, 0);
        uint32[] memory agos = new uint32[](2);
        agos[0] = agoEnd;
        agos[1] = agoEnd + window;
        try IClPool(pool).observe(agos) returns (int56[] memory ticks, uint160[] memory spl) {
            if (ticks.length < 2 || spl.length < 2 || spl[0] <= spl[1]) return (false, 0, 0);
            int56 average = (ticks[0] - ticks[1]) / int56(uint56(window));
            if (average > TickMath.MAX_TICK || average < -TickMath.MAX_TICK) return (false, 0, 0);
            uint160 sqrtPrice = TickMath.getSqrtRatioAtTick(int24(average));
            uint256 raw = feed.tokenIsToken1
                ? PoolPrice.quoteRawPerCurrency1(sqrtPrice, feed.tokenDecimals)
                : PoolPrice.quoteRawPerCurrency0(sqrtPrice, feed.tokenDecimals);
            if (raw == 0) return (false, 0, 0);
            uint256 delta = uint256(spl[0]) - uint256(spl[1]);
            harmonic = (uint256(window) << 128) / delta;
            return (true, raw * (10 ** (18 - feed.quoteDecimals)), harmonic);
        } catch {
            return (false, 0, 0);
        }
    }

    function _close(uint256 a, uint256 b, uint16 bps) internal pure returns (bool) {
        if (a == 0 || b == 0) return false;
        uint256 lo = a < b ? a : b;
        uint256 hi = a < b ? b : a;
        return ((hi - lo) * 10_000) / lo <= bps;
    }

    /// @dev Both pools must move the same way, and the smaller move must clear minMove.
    function _agree(uint256 startA, uint256 endA, uint256 startB, uint256 endB, uint16 minMove) internal pure returns (bool) {
        if (endA == startA || endB == startB || startA == 0 || startB == 0) return false;
        bool upA = endA > startA;
        bool upB = endB > startB;
        if (upA != upB) return false;
        if (_bps(startA, endA) < minMove || _bps(startB, endB) < minMove) return false;
        return true;
    }

    function _bps(uint256 startP, uint256 endP) internal pure returns (uint256) {
        uint256 diff = endP > startP ? endP - startP : startP - endP;
        return (diff * 10_000) / startP;
    }
}
