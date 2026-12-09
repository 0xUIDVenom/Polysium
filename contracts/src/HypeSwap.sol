// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title HypeSwap
/// @notice Swaps native HYPE to USDC on the hookless Uniswap v4 0.30% pool,
///         sends the Polysium fee to FeeReserve, and sends the USDC to the caller.
///         The caller buys on the exchange from their own wallet. This contract
///         never calls the exchange, so it does not consume walletCap.
///
/// Route verified on Elysium (chain 99901) at block 20,633,501:
///   Universal Router  0xA13f7611115752DEB2B13813BDDE16A5073e4b45
///   PoolManager       0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1
///   V4Quoter          0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5
///   Pool id           0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc
///   currency0 native HYPE, currency1 USDC 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65,
///   fee 3000, tickSpacing 60, hooks address(0).
///
/// The owner is intended to be Cash's Safe. Fee and reserve changes wait CHANGE_DELAY.
contract HypeSwap is Ownable2Step {
    /// @notice Hard cap. Set once in the constructor and never raised.
    uint16 public immutable MAX_FEE_BPS;
    uint16 public constant DEFAULT_FEE_BPS = 30;
    /// @notice A proposed fee or reserve cannot be applied before this delay.
    uint256 public constant CHANGE_DELAY = 2 days;
    uint24 public constant POOL_FEE = 3000;
    int24 public constant TICK_SPACING = 60;
    uint8 internal constant ACTION_SWAP_EXACT_IN_SINGLE = 0x06;
    uint8 internal constant ACTION_SETTLE_ALL = 0x0c;
    uint8 internal constant ACTION_TAKE_ALL = 0x0f;
    uint8 internal constant COMMAND_V4_SWAP = 0x10;

    struct PoolKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    /// @dev Matches Universal Router 2.1.2 ExactInputSingleParams, including minHopPriceX36.
    struct ExactInputSingle {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    struct PendingFee {
        uint16 bps;
        uint64 eta;
        bool active;
    }

    struct PendingReserve {
        address next;
        uint64 eta;
        bool active;
    }

    IUniversalRouter public immutable router;
    IUsdc public immutable usdc;

    address public feeReserve;
    uint16 public feeBps;
    PendingFee public pendingFee;
    PendingReserve public pendingReserve;
    uint256 private _lock = 1;

    error NotAContract();
    error ZeroAddress();
    error FeeTooHigh();
    error Expired();
    error Slippage();
    error BadAmount();
    error Reentrancy();
    error ReserveUnset();
    error TransferFailed();
    error RefundFailed();
    error TooEarly();
    error NothingPending();
    error RenounceDisabled();

    event Swapped(address indexed user, uint256 hypeIn, uint256 usdcOut, uint256 fee, uint256 net);
    event FeeBpsProposed(uint16 bps, uint64 eta);
    event FeeBpsSet(uint16 feeBps);
    event FeeBpsCancelled();
    event FeeReserveProposed(address indexed reserve, uint64 eta);
    event FeeReserveSet(address indexed reserve);
    event FeeReserveCancelled();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    /// @param usdc_          Elysium USDC. Must report 6 decimals.
    /// @param router_        Uniswap Universal Router bound to the Elysium v4 PoolManager.
    /// @param reserve_       FeeReserve or a later Rounds / pool contract. It must have code when set.
    /// @param initialOwner_  Intended to be Cash's Safe. Becomes the owner immediately.
    constructor(address usdc_, address router_, address reserve_, address initialOwner_) Ownable(initialOwner_) {
        MAX_FEE_BPS = 100;
        if (usdc_.code.length == 0 || router_.code.length == 0) revert NotAContract();
        if (reserve_.code.length == 0 || reserve_ == initialOwner_ || reserve_ == router_ || reserve_ == address(this)) {
            revert NotAContract();
        }
        if (IUsdc(usdc_).decimals() != 6) revert BadAmount();
        usdc = IUsdc(usdc_);
        router = IUniversalRouter(router_);
        feeReserve = reserve_;
        feeBps = DEFAULT_FEE_BPS;
        emit FeeReserveSet(reserve_);
    }

    /// @notice Ownership stays with the Safe. Renounce would freeze fee and reserve changes.
    function renounceOwnership() public view override onlyOwner {
        revert RenounceDisabled();
    }

    /// @notice Pool id for native HYPE / `usdc_` at the hardcoded 0.30% hookless key.
    function nativeUsdcPoolId(address usdc_) public pure returns (bytes32) {
        return keccak256(abi.encode(address(0), usdc_, POOL_FEE, TICK_SPACING, address(0)));
    }

    /// @notice Start a fee change. It can be applied only after CHANGE_DELAY, and only if it is within MAX_FEE_BPS.
    function proposeFeeBps(uint16 next) external onlyOwner {
        if (next > MAX_FEE_BPS) revert FeeTooHigh();
        uint64 eta = uint64(block.timestamp + CHANGE_DELAY);
        pendingFee = PendingFee({bps: next, eta: eta, active: true});
        emit FeeBpsProposed(next, eta);
    }

    function applyFeeBps() external onlyOwner {
        PendingFee memory pending = pendingFee;
        if (!pending.active) revert NothingPending();
        if (block.timestamp < pending.eta) revert TooEarly();
        if (pending.bps > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = pending.bps;
        delete pendingFee;
        emit FeeBpsSet(pending.bps);
    }

    function cancelFeeBps() external onlyOwner {
        if (!pendingFee.active) revert NothingPending();
        delete pendingFee;
        emit FeeBpsCancelled();
    }

    /// @notice Start a reserve change. The new address must already be a contract, and must not be the owner.
    function proposeFeeReserve(address next) external onlyOwner {
        _checkReserve(next);
        uint64 eta = uint64(block.timestamp + CHANGE_DELAY);
        pendingReserve = PendingReserve({next: next, eta: eta, active: true});
        emit FeeReserveProposed(next, eta);
    }

    function applyFeeReserve() external onlyOwner {
        PendingReserve memory pending = pendingReserve;
        if (!pending.active) revert NothingPending();
        if (block.timestamp < pending.eta) revert TooEarly();
        _checkReserve(pending.next);
        feeReserve = pending.next;
        delete pendingReserve;
        emit FeeReserveSet(pending.next);
    }

    function cancelFeeReserve() external onlyOwner {
        if (!pendingReserve.active) revert NothingPending();
        delete pendingReserve;
        emit FeeReserveCancelled();
    }

    /// @notice Swap `msg.value` HYPE to USDC, take the fee, and pay the rest to the caller.
    /// @param minUsdcOut Minimum USDC from the pool, before the Polysium fee.
    /// @param deadline   Unix time after which the router and this contract both refuse the swap.
    function swap(uint256 minUsdcOut, uint256 deadline) external payable nonReentrant returns (uint256 net) {
        if (block.timestamp > deadline) revert Expired();
        if (msg.value == 0 || msg.value > type(uint128).max) revert BadAmount();
        if (minUsdcOut == 0 || minUsdcOut > type(uint128).max) revert BadAmount();
        address reserve = feeReserve;
        if (reserve.code.length == 0) revert ReserveUnset();

        uint256 carriedHype = address(this).balance - msg.value;
        uint256 usdcBefore = usdc.balanceOf(address(this));
        _swap(uint128(msg.value), uint128(minUsdcOut), deadline);

        uint256 got = usdc.balanceOf(address(this)) - usdcBefore;
        if (got < minUsdcOut) revert Slippage();
        uint256 fee = (got * feeBps) / 10_000;
        net = got - fee;
        if (fee > 0 && !usdc.transfer(reserve, fee)) revert TransferFailed();
        if (net > 0 && !usdc.transfer(msg.sender, net)) revert TransferFailed();

        uint256 hypeRefund = address(this).balance - carriedHype;
        if (hypeRefund > 0) {
            (bool ok,) = msg.sender.call{value: hypeRefund}("");
            if (!ok) revert RefundFailed();
        }

        emit Swapped(msg.sender, msg.value, got, fee, net);
    }

    /// @dev Accept HYPE the router returns mid-swap. No logic here; the lock is already held.
    receive() external payable {}

    function _checkReserve(address next) internal view {
        if (next.code.length == 0) revert NotAContract();
        if (next == owner() || next == address(this) || next == address(router)) revert NotAContract();
    }

    function _swap(uint128 amountIn, uint128 minUsdcOut, uint256 deadline) internal {
        bytes memory commands = abi.encodePacked(COMMAND_V4_SWAP);
        bytes memory actions = abi.encodePacked(ACTION_SWAP_EXACT_IN_SINGLE, ACTION_SETTLE_ALL, ACTION_TAKE_ALL);
        PoolKey memory key = PoolKey({
            currency0: address(0),
            currency1: address(usdc),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: address(0)
        });
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(
            ExactInputSingle({
                poolKey: key,
                zeroForOne: true,
                amountIn: amountIn,
                amountOutMinimum: minUsdcOut,
                minHopPriceX36: 0,
                hookData: ""
            })
        );
        params[1] = abi.encode(address(0), uint256(amountIn));
        params[2] = abi.encode(address(usdc), uint256(minUsdcOut));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
        router.execute{value: amountIn}(commands, inputs, deadline);
    }
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IUsdc {
    function decimals() external view returns (uint8);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}
