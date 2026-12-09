// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Price of one whole asset token, in USD, with 18 decimals.
/// `ok` is false when the source cannot answer. Rounds then refunds.
interface IPriceSource {
    function consult(bytes32 assetId, uint32 endTime, uint32 window, bytes calldata data)
        external
        view
        returns (bool ok, uint256 priceWad);
}
