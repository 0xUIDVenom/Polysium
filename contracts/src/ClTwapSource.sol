// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPriceSource} from "./IPriceSource.sol";
import {PoolPrice} from "./PoolPrice.sol";
import {TickMath} from "./TickMath.sol";

interface IClPool {
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);

    function liquidity() external view returns (uint128);
}

/// @notice Primary price source. Reads a 5-minute observe() average on two concentrated-liquidity pools
/// and refuses when they disagree by more than the owner-set bound.
contract ClTwapSource is IPriceSource {
    uint16 public constant MAX_DEVIATION_BPS = 200;

    struct Feed {
        address poolA;
        address poolB;
        bool tokenIsToken1;
        uint8 tokenDecimals;
        uint8 quoteDecimals;
        uint16 maxDeviationBps;
        uint128 minLiquidity;
        bool exists;
    }

    address public owner;
    mapping(bytes32 => Feed) public feeds;

    event FeedSet(bytes32 indexed assetId, address poolA, address poolB, uint16 maxDeviationBps);
    event OwnerSet(address indexed owner);

    error NotOwner();
    error BadFeed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert BadFeed();
        owner = next;
        emit OwnerSet(next);
    }

    /// @notice Both pools must quote the same pair. HYPE uses WHYPE as token1 and USDC as token0.
    function setFeed(
        bytes32 assetId,
        address poolA,
        address poolB,
        bool tokenIsToken1,
        uint8 tokenDecimals,
        uint8 quoteDecimals,
        uint16 maxDeviationBps,
        uint128 minLiquidity
    ) external onlyOwner {
        if (poolA == address(0) || poolB == address(0) || poolA == poolB) revert BadFeed();
        if (tokenDecimals > 18 || quoteDecimals > 18) revert BadFeed();
        if (maxDeviationBps == 0 || maxDeviationBps > MAX_DEVIATION_BPS) revert BadFeed();
        if (minLiquidity == 0) revert BadFeed();
        feeds[assetId] = Feed({
            poolA: poolA,
            poolB: poolB,
            tokenIsToken1: tokenIsToken1,
            tokenDecimals: tokenDecimals,
            quoteDecimals: quoteDecimals,
            maxDeviationBps: maxDeviationBps,
            minLiquidity: minLiquidity,
            exists: true
        });
        emit FeedSet(assetId, poolA, poolB, maxDeviationBps);
    }

    function consult(bytes32 assetId, uint32 endTime, uint32 window, bytes calldata)
        external
        view
        returns (bool ok, uint256 priceWad)
    {
        Feed storage feed = feeds[assetId];
        if (!feed.exists || window == 0 || block.timestamp < endTime) return (false, 0);
        if (uint256(block.timestamp - endTime) + window > type(uint32).max) return (false, 0);
        uint32 agoEnd = uint32(block.timestamp - endTime);
        uint32 agoStart = agoEnd + window;
        (bool okA, uint256 priceA) = _twap(feed, feed.poolA, agoEnd, agoStart);
        (bool okB, uint256 priceB) = _twap(feed, feed.poolB, agoEnd, agoStart);
        if (!okA || !okB || priceA == 0 || priceB == 0) return (false, 0);
        uint256 lo = priceA < priceB ? priceA : priceB;
        uint256 hi = priceA < priceB ? priceB : priceA;
        if (((hi - lo) * 10_000) / lo > feed.maxDeviationBps) return (false, 0);
        if (!_liquid(feed.poolA, feed.minLiquidity) || !_liquid(feed.poolB, feed.minLiquidity)) return (false, 0);
        return (true, (priceA + priceB) / 2);
    }

    function _twap(Feed storage feed, address pool, uint32 agoEnd, uint32 agoStart) internal view returns (bool, uint256) {
        uint32[] memory agos = new uint32[](2);
        agos[0] = agoEnd;
        agos[1] = agoStart;
        try IClPool(pool).observe(agos) returns (int56[] memory ticks, uint160[] memory) {
            if (ticks.length < 2) return (false, 0);
            int56 average = (ticks[0] - ticks[1]) / int56(uint56(agoStart - agoEnd));
            if (average > TickMath.MAX_TICK || average < -TickMath.MAX_TICK) return (false, 0);
            uint160 sqrtPrice = TickMath.getSqrtRatioAtTick(int24(average));
            uint256 raw = feed.tokenIsToken1
                ? PoolPrice.quoteRawPerCurrency1(sqrtPrice, feed.tokenDecimals)
                : PoolPrice.quoteRawPerCurrency0(sqrtPrice, feed.tokenDecimals);
            if (raw == 0) return (false, 0);
            return (true, raw * (10 ** (18 - feed.quoteDecimals)));
        } catch {
            return (false, 0);
        }
    }

    function _liquid(address pool, uint128 minLiquidity) internal view returns (bool) {
        try IClPool(pool).liquidity() returns (uint128 liquidity) {
            return liquidity >= minLiquidity;
        } catch {
            return false;
        }
    }
}
