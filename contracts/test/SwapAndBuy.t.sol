// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";
import {FeeReserve} from "../src/FeeReserve.sol";
import {SwapAndBuy} from "../src/SwapAndBuy.sol";

contract MockUsdc {
    string public name = "USDC";
    string public symbol = "USDC";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract MockRouter {
    MockUsdc public usdc;
    uint256 public payout;
    uint256 public keep;
    uint256 public calls;
    uint256 public marketId;
    address public attacker;
    bool public reentered;
    bool private busy;

    constructor(MockUsdc usdc_) {
        usdc = usdc_;
    }

    function setPayout(uint256 next) external {
        payout = next;
    }

    function setKeep(uint256 next) external {
        keep = next;
    }

    function setAttacker(address next) external {
        attacker = next;
    }

    function setMarketId(uint256 next) external {
        marketId = next;
    }

    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable {
        calls++;
        if (busy) {
            usdc.mint(msg.sender, payout);
            return;
        }
        busy = true;
        require(block.timestamp <= deadline, "deadline");
        require(commands.length == 1 && uint8(commands[0]) == 0x10, "command");
        (bytes memory actions, bytes[] memory params) = abi.decode(inputs[0], (bytes, bytes[]));
        require(actions.length == 3, "actions");
        require(uint8(actions[0]) == 0x06 && uint8(actions[1]) == 0x0c && uint8(actions[2]) == 0x0f, "ids");
        SwapAndBuy.ExactInputSingle memory swapParams = abi.decode(params[0], (SwapAndBuy.ExactInputSingle));
        require(swapParams.amountIn == msg.value, "amountIn");
        require(swapParams.zeroForOne, "direction");
        require(swapParams.poolKey.currency0 == address(0), "native");
        require(swapParams.poolKey.fee == 3000 && swapParams.poolKey.tickSpacing == 60, "pool");
        require(swapParams.poolKey.hooks == address(0), "hooks");
        require(swapParams.minHopPriceX36 == 0, "price floor");
        if (payout < swapParams.amountOutMinimum) revert("slip");
        if (attacker != address(0)) {
            (bool ok,) = attacker.call{value: 0.01 ether}(
                abi.encodeWithSelector(ReenterProbe.poke.selector, msg.sender, marketId, uint256(1e6), uint256(1e6))
            );
            reentered = ok;
        }
        usdc.mint(msg.sender, payout);
        uint256 back = address(this).balance > keep ? address(this).balance - keep : 0;
        if (back > 0) {
            (bool ok,) = msg.sender.call{value: back}("");
            require(ok, "refund router");
        }
        busy = false;
    }

    receive() external payable {}
}

/// @dev Calls back into the helper while the router still holds the lock.
contract ReenterProbe {
    bool public entered;
    bool public blocked;

    function poke(address helper, uint256 marketId, uint256 minUsdcOut, uint256 investment) external payable {
        try SwapAndBuy(payable(helper)).swapAndBuy{value: msg.value}(
            marketId, 0, minUsdcOut, investment, 0, block.timestamp + 1 days
        ) {
            entered = true;
        } catch {
            blocked = true;
        }
        if (address(this).balance > 0) {
            (bool ok,) = msg.sender.call{value: address(this).balance}("");
            require(ok);
        }
    }
}

contract SwapAndBuyTest is Test {
    uint256 constant UNIT = 1e6;
    bytes32 constant NATIVE_POOL =
        0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc;

    MockUsdc usdc;
    PolysiumExchange ex;
    MockRouter router;
    FeeReserve reserve;
    SwapAndBuy helper;
    ReenterProbe probe;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public {
        usdc = new MockUsdc();
        ex = new PolysiumExchange(address(usdc), address(this));
        ex.setGlobalCap(50_000_000 * UNIT);
        ex.setWalletCap(0);
        usdc.mint(address(this), 1_000_000 * UNIT);
        usdc.approve(address(ex), type(uint256).max);
        router = new MockRouter(usdc);
        reserve = new FeeReserve(address(usdc), address(this));
        helper = new SwapAndBuy(address(ex), address(router), address(reserve));
        probe = new ReenterProbe();
        router.setAttacker(address(0));
        vm.deal(alice, 10 ether);
        vm.deal(address(router), 0);
    }

    function _names() internal pure returns (string[] memory names) {
        names = new string[](2);
        names[0] = "Yes";
        names[1] = "No";
    }

    function _market() internal returns (uint256 id) {
        id = ex.createMarket(
            "Will HYPE clear the line?",
            "Yes if the reference print is at or above the line.",
            "crypto",
            "Price",
            _names(),
            false,
            uint64(block.timestamp + 7 days),
            address(this),
            0,
            0,
            10_000 * UNIT,
            1_000_000 * UNIT,
            "https://polysium.app/resolution/print",
            0
        );
    }

    function test_poolIdMatchesTheVerifiedNativePool() public view {
        assertEq(helper.nativeUsdcPoolId(0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65), NATIVE_POOL);
    }

    function test_slippageRevertsAndReturnsHype() public {
        uint256 id = _market();
        router.setPayout(1 * UNIT);
        uint256 before = alice.balance;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("Error(string)", "slip"));
        helper.swapAndBuy{value: 1 ether}(id, 0, 2 * UNIT, 1 * UNIT, 0, block.timestamp + 10 minutes);
        assertEq(alice.balance, before);
        assertEq(usdc.balanceOf(address(helper)), 0);
        assertEq(usdc.balanceOf(address(reserve)), 0);
        assertEq(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
    }

    function test_feeCapAndFullFeeToReserve() public {
        uint256 id = _market();
        vm.expectRevert(SwapAndBuy.FeeTooHigh.selector);
        helper.setFeeBps(101);
        helper.setFeeBps(100);
        assertEq(helper.feeBps(), 100);

        vm.prank(alice);
        vm.expectRevert(SwapAndBuy.NotOwner.selector);
        helper.setFeeBps(30);

        vm.expectRevert(SwapAndBuy.NotAContract.selector);
        helper.setFeeReserve(bob);
        vm.expectRevert(SwapAndBuy.NotAContract.selector);
        helper.setFeeReserve(address(this));

        router.setPayout(10_000 * UNIT);
        router.setKeep(0.2 ether);
        uint256 hypeBefore = alice.balance;
        uint256 ownerUsdc = usdc.balanceOf(address(this));
        vm.prank(alice);
        helper.swapAndBuy{value: 1 ether}(id, 0, 10_000 * UNIT, 9_900 * UNIT, 0, block.timestamp + 10 minutes);

        assertEq(usdc.balanceOf(address(reserve)), 100 * UNIT);
        assertEq(usdc.balanceOf(address(this)), ownerUsdc);
        assertEq(usdc.balanceOf(alice), 0);
        assertEq(usdc.balanceOf(address(helper)), 0);
        assertEq(address(helper).balance, 0);
        assertEq(alice.balance, hypeBefore - 0.2 ether);
        assertGt(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
        assertEq(ex.balanceOf(ex.tokenId(id, 0), address(helper)), 0);
        assertEq(ex.walletCost(id, address(helper)), 9_900 * UNIT);
        assertEq(ex.walletCost(id, alice), 0);
    }

    function test_defaultFeeIsThirtyBips() public {
        uint256 id = _market();
        assertEq(helper.feeBps(), 30);
        router.setPayout(1_000 * UNIT);
        vm.prank(alice);
        helper.swapAndBuy{value: 1 ether}(id, 0, 1_000 * UNIT, 997 * UNIT, 0, block.timestamp + 10 minutes);
        assertEq(usdc.balanceOf(address(reserve)), 3 * UNIT);
        assertEq(usdc.balanceOf(alice), 0);
    }

    function test_reentrancyFromTheRouterIsRejected() public {
        uint256 id = _market();
        router.setAttacker(address(probe));
        router.setMarketId(id);
        router.setPayout(5 * UNIT);
        vm.prank(alice);
        helper.swapAndBuy{value: 1 ether}(id, 0, 5 * UNIT, 4 * UNIT, 0, block.timestamp + 10 minutes);
        assertTrue(probe.blocked());
        assertFalse(probe.entered());
        assertEq(router.calls(), 1);
        assertGt(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
        assertEq(ex.balanceOf(ex.tokenId(id, 0), address(probe)), 0);
        assertEq(usdc.balanceOf(address(helper)), 0);
    }

    function test_leftoverHypeAndUsdcAreRefunded() public {
        uint256 id = _market();
        router.setPayout(5 * UNIT);
        router.setKeep(0.25 ether);
        uint256 hypeBefore = alice.balance;
        uint256 quoted = ex.quoteBuy(id, 1, 2 * UNIT);
        vm.prank(alice);
        helper.swapAndBuy{value: 1 ether}(id, 1, 4 * UNIT, 2 * UNIT, quoted, block.timestamp + 10 minutes);

        uint256 fee = (5 * UNIT * 30) / 10_000;
        assertEq(fee, 15_000);
        assertEq(usdc.balanceOf(address(reserve)), fee);
        assertEq(usdc.balanceOf(alice), 5 * UNIT - fee - 2 * UNIT);
        assertEq(usdc.balanceOf(address(helper)), 0);
        assertEq(address(helper).balance, 0);
        assertEq(alice.balance, hypeBefore - 0.25 ether);
        assertEq(ex.balanceOf(ex.tokenId(id, 1), alice), quoted);
    }

    function test_expiredDeadlineDoesNotCallTheRouter() public {
        uint256 id = _market();
        router.setPayout(5 * UNIT);
        vm.prank(alice);
        vm.expectRevert(SwapAndBuy.Expired.selector);
        helper.swapAndBuy{value: 1 ether}(id, 0, 1 * UNIT, 1 * UNIT, 0, block.timestamp - 1);
        assertEq(router.calls(), 0);
        assertEq(alice.balance, 10 ether);
    }

    function test_walletCapCountsTheHelper() public {
        uint256 id = _market();
        ex.setWalletCap(3 * UNIT);
        router.setPayout(3 * UNIT);
        vm.prank(alice);
        helper.swapAndBuy{value: 1 ether}(id, 0, 3 * UNIT, 2 * UNIT, 0, block.timestamp + 10 minutes);
        router.setPayout(3 * UNIT);
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        vm.expectRevert(PolysiumExchange.CapExceeded.selector);
        helper.swapAndBuy{value: 1 ether}(id, 0, 3 * UNIT, 2 * UNIT, 0, block.timestamp + 10 minutes);
    }

    function test_reserveForwardsOnlyToAContract() public {
        usdc.mint(address(reserve), 8 * UNIT);
        vm.expectRevert(FeeReserve.NotAContract.selector);
        reserve.forward(bob);
        FeeReserve next = new FeeReserve(address(usdc), address(this));
        reserve.forward(address(next));
        assertEq(usdc.balanceOf(address(reserve)), 0);
        assertEq(usdc.balanceOf(address(next)), 8 * UNIT);
        assertEq(usdc.balanceOf(bob), 0);
    }
}

contract SwapAndBuyForkTest is Test {
    uint256 constant UNIT = 1e6;
    address constant EXCHANGE = 0x0888F39239835BC91EC82A70f74DD6DfF9A073fE;
    address constant ROUTER = 0xA13f7611115752DEB2B13813BDDE16A5073e4b45;
    address constant QUOTER = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;

    function testFork_quoterAndSwapBuysOnTheLivePool() public {
        vm.createSelectFork(vm.rpcUrl("elysium"));
        FeeReserve reserve = new FeeReserve(USDC, address(this));
        SwapAndBuy helper = new SwapAndBuy(EXCHANGE, ROUTER, address(reserve));
        assertEq(helper.nativeUsdcPoolId(USDC), bytes32(0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc));

        uint256 hypeIn = 0.05 ether;
        (uint256 quoted,) = IQuoter(QUOTER).quoteExactInputSingle(
            IQuoter.QuoteExactSingleParams({
                poolKey: IQuoter.PoolKey({
                    currency0: address(0),
                    currency1: USDC,
                    fee: 3000,
                    tickSpacing: 60,
                    hooks: address(0)
                }),
                zeroForOne: true,
                exactAmount: uint128(hypeIn),
                hookData: ""
            })
        );
        assertGt(quoted, 2 * UNIT);
        assertLt(quoted, 5 * UNIT);

        address alice = makeAddr("alice-fork");
        vm.deal(alice, 1 ether);
        uint256 minOut = (quoted * 99) / 100;
        uint256 fee = (minOut * 30) / 10_000;
        uint256 investment = 1 * UNIT;
        assertGt(minOut - fee, investment);

        vm.prank(alice);
        helper.swapAndBuy{value: hypeIn}(0, 0, minOut, investment, 1, block.timestamp + 10 minutes);

        PolysiumExchange ex = PolysiumExchange(EXCHANGE);
        assertGt(ex.balanceOf(ex.tokenId(0, 0), alice), 0);
        assertEq(ex.balanceOf(ex.tokenId(0, 0), address(helper)), 0);
        assertGe(IUsdc(USDC).balanceOf(address(reserve)), (minOut * 30) / 10_000);
        assertEq(IUsdc(USDC).balanceOf(address(helper)), 0);
        assertEq(address(helper).balance, 0);
        assertGe(alice.balance, 1 ether - hypeIn);
        assertLe(alice.balance, 1 ether);
    }
}

interface IUsdc {
    function balanceOf(address account) external view returns (uint256);
}

interface IQuoter {
    struct PoolKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct QuoteExactSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 exactAmount;
        bytes hookData;
    }

    function quoteExactInputSingle(QuoteExactSingleParams memory params)
        external
        returns (uint256 amountOut, uint256 gasEstimate);
}
