// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

library PriceStatus {
    uint8 internal constant OK = 1;
    uint8 internal constant REFUND = 2;
    uint8 internal constant RETRY = 3;
}

/// @notice Start and end prices are 1e18 USD per whole token.
/// OK means both numbers are usable. REFUND means the round cannot be priced.
/// RETRY means a signed source has no usable signatures yet; settle must revert.
interface IPriceSource {
    function kind() external view returns (uint8);

    function snapshot(bytes32 assetId) external view returns (bytes memory);

    function quote(bytes memory params, bytes32 assetId, uint32 lock, uint32 window, bytes calldata data)
        external
        view
        returns (uint8 status, uint256 startPrice, uint256 endPrice);
}
