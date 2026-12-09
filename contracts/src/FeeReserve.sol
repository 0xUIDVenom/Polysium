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
///         The owner proposes a recipient. After CHANGE_DELAY the full USDC balance
///         can be sent there. The recipient must have code when the transfer is applied,
///         which rejects an empty address. A contract can still be a wallet, or can
///         send the tokens on, so this is a delay, not a ban on personal wallets.
///         The owner is intended to be Cash's Safe. Ownership moves through Ownable2Step.
contract FeeReserve is Ownable2Step {
    /// @notice Same wait as HypeSwap's fee and reserve changes.
    uint256 public constant CHANGE_DELAY = 2 days;

    struct PendingForward {
        address next;
        uint64 eta;
        bool active;
    }

    IFeeUsdc public immutable usdc;
    PendingForward public pendingForward;

    error NotAContract();
    error ZeroAddress();
    error TransferFailed();
    error TooEarly();
    error NothingPending();
    error RenounceDisabled();

    event ForwardProposed(address indexed to, uint64 eta);
    event Forwarded(address indexed to, uint256 amount);
    event ForwardCancelled();

    constructor(address usdc_, address initialOwner_) Ownable(initialOwner_) {
        if (usdc_ == address(0)) revert ZeroAddress();
        usdc = IFeeUsdc(usdc_);
    }

    /// @notice Ownership stays with the Safe. Renounce would freeze the fee balance.
    function renounceOwnership() public view override onlyOwner {
        revert RenounceDisabled();
    }

    /// @notice Record who should receive the balance. The address must already have code.
    function proposeForward(address next) external onlyOwner {
        if (next.code.length == 0) revert NotAContract();
        uint64 eta = uint64(block.timestamp + CHANGE_DELAY);
        pendingForward = PendingForward({next: next, eta: eta, active: true});
        emit ForwardProposed(next, eta);
    }

    /// @notice Send the entire USDC balance to the proposed recipient once the delay has passed.
    function applyForward() external onlyOwner {
        PendingForward memory pending = pendingForward;
        if (!pending.active) revert NothingPending();
        if (block.timestamp < pending.eta) revert TooEarly();
        if (pending.next.code.length == 0) revert NotAContract();
        delete pendingForward;
        uint256 amount = usdc.balanceOf(address(this));
        if (amount > 0 && !usdc.transfer(pending.next, amount)) revert TransferFailed();
        emit Forwarded(pending.next, amount);
    }

    function cancelForward() external onlyOwner {
        if (!pendingForward.active) revert NothingPending();
        delete pendingForward;
        emit ForwardCancelled();
    }
}
