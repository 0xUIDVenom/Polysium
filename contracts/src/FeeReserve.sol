// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

interface IFeeUsdc {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @title FeeReserve
/// @notice Holds the Polysium swap fee until Rounds or the liquidity pool exists.
///         The whole balance can move only to another contract, never to an EOA.
///         The owner is intended to be Cash's Safe. Ownership moves through Ownable2Step.
contract FeeReserve is Ownable2Step {
    IFeeUsdc public immutable usdc;

    error NotAContract();
    error ZeroAddress();
    error TransferFailed();

    event Forwarded(address indexed to, uint256 amount);

    constructor(address usdc_, address initialOwner_) Ownable(initialOwner_) {
        if (usdc_ == address(0)) revert ZeroAddress();
        usdc = IFeeUsdc(usdc_);
    }

    /// @notice Send the entire USDC balance to another contract.
    function forward(address next) external onlyOwner {
        if (next.code.length == 0) revert NotAContract();
        uint256 amount = usdc.balanceOf(address(this));
        if (amount == 0) return;
        if (!usdc.transfer(next, amount)) revert TransferFailed();
        emit Forwarded(next, amount);
    }
}
