// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Converts a Uniswap v4 sqrtPriceX96 into whole-token prices.
/// The HYPE/USDC pool uses native HYPE as currency0 and USDC (6 decimals) as currency1.
library PoolPrice {
    /// @dev USDC raw (6 decimals) paid for 1 whole currency0 token, from sqrtPriceX96.
    function quoteRawPerCurrency0(uint160 sqrtPriceX96, uint8 currency0Decimals) internal pure returns (uint256) {
        uint256 sq = uint256(sqrtPriceX96) * uint256(sqrtPriceX96);
        return (sq * (10 ** currency0Decimals)) / (uint256(1) << 192);
    }

    /// @dev USDC raw paid for 1 whole currency1 token. Inverts the pool ratio.
    function quoteRawPerCurrency1(uint160 sqrtPriceX96, uint8 currency1Decimals) internal pure returns (uint256) {
        uint256 sq = uint256(sqrtPriceX96) * uint256(sqrtPriceX96);
        if (sq == 0) return 0;
        return ((uint256(1) << 192) * (10 ** currency1Decimals)) / sq;
    }

    /// @dev 1e18 USD for the HYPE/USDC pool (currency0 = HYPE, 18 decimals).
    function hypeUsdWad(uint160 sqrtPriceX96) internal pure returns (uint256) {
        return quoteRawPerCurrency0(sqrtPriceX96, 18) * 1e12;
    }
}
