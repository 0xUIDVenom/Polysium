// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title SwapAndBuy
/// @notice One transaction: native HYPE to USDC on the hookless Uniswap v4 0.30% pool,
///         a Polysium fee to FeeReserve, then a buy on the immutable exchange.
///
/// Route verified on Elysium (chain 99901) at block 20,633,501:
///   Universal Router  0xA13f7611115752DEB2B13813BDDE16A5073e4b45
///   PoolManager       0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1
///   V4Quoter          0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5
///   Pool id           0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc
///   currency0 native HYPE, currency1 USDC 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65,
///   fee 3000, tickSpacing 60, hooks address(0).
///   quoteExactInputSingle(1 HYPE) returned 58.854157 USDC.
///
/// The exchange mints outcome shares to the caller, so this contract buys and then
/// transfers the shares to the user. The exchange's per-wallet cap therefore applies
/// to this contract, not to each trader.
contract SwapAndBuy {
    uint16 public constant MAX_FEE_BPS = 100;
    uint16 public constant DEFAULT_FEE_BPS = 30;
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

    IPolysiumExchange public immutable exchange;
    IUniversalRouter public immutable router;
    IUsdc public immutable usdc;

    address public owner;
    address public pendingOwner;
    address public feeReserve;
    uint16 public feeBps;
    uint256 private _lock = 1;

    error NotOwner();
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

    event SwapAndBuyExecuted(
        address indexed user,
        uint256 indexed marketId,
        uint8 outcome,
        uint256 hypeIn,
        uint256 usdcOut,
        uint256 fee,
        uint256 investment,
        uint256 shares
    );
    event FeeBpsSet(uint16 feeBps);
    event FeeReserveSet(address indexed reserve);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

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

    /// @param exchange_ Immutable Polysium exchange. Its quote token is the USDC this route sells into.
    /// @param router_   Uniswap Universal Router bound to the Elysium v4 PoolManager.
    /// @param reserve_  FeeReserve or a later Rounds / pool contract. Never an EOA, and never the deployer.
    constructor(address exchange_, address router_, address reserve_) {
        if (exchange_.code.length == 0 || router_.code.length == 0) revert NotAContract();
        if (reserve_.code.length == 0 || reserve_ == msg.sender) revert NotAContract();
        if (reserve_ == exchange_ || reserve_ == router_) revert NotAContract();
        exchange = IPolysiumExchange(exchange_);
        router = IUniversalRouter(router_);
        usdc = IUsdc(exchange.quote());
        if (address(usdc) == address(0)) revert ZeroAddress();
        feeReserve = reserve_;
        owner = msg.sender;
        feeBps = DEFAULT_FEE_BPS;
        emit FeeReserveSet(reserve_);
    }

    /// @notice Pool id for native HYPE / `usdc_` at the hardcoded 0.30% hookless key.
    function nativeUsdcPoolId(address usdc_) public pure returns (bytes32) {
        return keccak256(abi.encode(address(0), usdc_, POOL_FEE, TICK_SPACING, address(0)));
    }

    function transferOwnership(address next) external onlyOwner {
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

    /// @notice Fee in bips of the USDC the swap returns. Hard ceiling is 1% (100 bips).
    function setFeeBps(uint16 next) external onlyOwner {
        if (next > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = next;
        emit FeeBpsSet(next);
    }

    /// @notice Point the fee at another contract. Rejects EOAs, the owner, this contract, the exchange, and the router.
    function setFeeReserve(address next) external onlyOwner {
        if (next.code.length == 0) revert NotAContract();
        if (next == owner || next == address(this) || next == address(exchange) || next == address(router)) {
            revert NotAContract();
        }
        feeReserve = next;
        emit FeeReserveSet(next);
    }

    /// @notice Swap `msg.value` HYPE to USDC, take the fee, buy `outcome`, and give the shares to the caller.
    /// @param minUsdcOut  Minimum USDC from the pool, before the Polysium fee.
    /// @param investment  USDC spent on the exchange buy. Must already cover the exchange minimum.
    /// @param minShares   Minimum outcome shares. A second slippage bound, checked by the exchange.
    /// @param deadline    Unix time after which the router and this contract both refuse the swap.
    function swapAndBuy(
        uint256 marketId,
        uint8 outcome,
        uint256 minUsdcOut,
        uint256 investment,
        uint256 minShares,
        uint256 deadline
    ) external payable nonReentrant {
        if (block.timestamp > deadline) revert Expired();
        if (msg.value == 0 || msg.value > type(uint128).max) revert BadAmount();
        if (minUsdcOut == 0 || minUsdcOut > type(uint128).max || investment == 0) revert BadAmount();
        address reserve = feeReserve;
        if (reserve.code.length == 0) revert ReserveUnset();

        uint256 carriedHype = address(this).balance - msg.value;
        uint256 usdcBefore = usdc.balanceOf(address(this));
        _swap(uint128(msg.value), uint128(minUsdcOut), deadline);

        uint256 got = usdc.balanceOf(address(this)) - usdcBefore;
        if (got < minUsdcOut) revert Slippage();
        uint256 fee = (got * feeBps) / 10_000;
        if (got - fee < investment) revert Slippage();
        if (fee > 0 && !usdc.transfer(reserve, fee)) revert TransferFailed();

        if (!usdc.approve(address(exchange), investment)) revert TransferFailed();
        uint256 token = exchange.tokenId(marketId, outcome);
        uint256 sharesBefore = exchange.balanceOf(token, address(this));
        exchange.buy(marketId, outcome, investment, minShares);
        if (!usdc.approve(address(exchange), 0)) revert TransferFailed();
        uint256 shares = exchange.balanceOf(token, address(this)) - sharesBefore;
        if (shares < minShares) revert Slippage();
        exchange.safeTransferFrom(address(this), msg.sender, token, shares, "");

        uint256 leftover = usdc.balanceOf(address(this)) - usdcBefore;
        if (leftover > 0 && !usdc.transfer(msg.sender, leftover)) revert TransferFailed();

        uint256 hypeRefund = address(this).balance - carriedHype;
        if (hypeRefund > 0) {
            (bool ok,) = msg.sender.call{value: hypeRefund}("");
            if (!ok) revert RefundFailed();
        }

        emit SwapAndBuyExecuted(msg.sender, marketId, outcome, msg.value, got, fee, investment, shares);
    }

    /// @dev Accept HYPE the router returns mid-swap. No logic here; the lock is already held.
    receive() external payable {}

    function _swap(uint128 amountIn, uint128 minUsdcOut, uint256 deadline) internal {
        bytes memory commands = abi.encodePacked(COMMAND_V4_SWAP);
        bytes memory actions = abi.encodePacked(
            ACTION_SWAP_EXACT_IN_SINGLE, ACTION_SETTLE_ALL, ACTION_TAKE_ALL
        );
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

interface IPolysiumExchange {
    function quote() external view returns (address);
    function buy(uint256 id, uint8 outcome, uint256 investment, uint256 minShares) external;
    function balanceOf(uint256 id, address account) external view returns (uint256);
    function tokenId(uint256 marketId, uint8 outcome) external pure returns (uint256);
    function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes calldata data) external;
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IUsdc {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}
