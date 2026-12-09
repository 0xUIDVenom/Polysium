// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface IFeeUsdc {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @title FeeReserve
/// @notice Holds the Polysium swap fee until Rounds or the liquidity pool exists.
///         The whole balance can move only to another contract, never to an EOA.
contract FeeReserve {
    address public owner;
    address public pendingOwner;
    IFeeUsdc public immutable usdc;

    error NotOwner();
    error NotAContract();
    error ZeroAddress();
    error TransferFailed();

    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Forwarded(address indexed to, uint256 amount);

    constructor(address usdc_, address owner_) {
        if (usdc_ == address(0) || owner_ == address(0)) revert ZeroAddress();
        usdc = IFeeUsdc(usdc_);
        owner = owner_;
    }

    function transferOwnership(address next) external {
        if (msg.sender != owner) revert NotOwner();
        if (next == address(0)) revert ZeroAddress();
        pendingOwner = next;
        emit OwnershipTransferStarted(owner, next);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    /// @notice Send the entire USDC balance to another contract.
    function forward(address next) external {
        if (msg.sender != owner) revert NotOwner();
        if (next.code.length == 0) revert NotAContract();
        uint256 amount = usdc.balanceOf(address(this));
        if (amount == 0) return;
        if (!usdc.transfer(next, amount)) revert TransferFailed();
        emit Forwarded(next, amount);
    }
}
