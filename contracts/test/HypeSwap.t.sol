// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PolysiumExchange} from "../src/PolysiumExchange.sol";
import {FeeReserve} from "../src/FeeReserve.sol";
import {HypeSwap} from "../src/HypeSwap.sol";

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
        HypeSwap.ExactInputSingle memory swapParams = abi.decode(params[0], (HypeSwap.ExactInputSingle));
        require(swapParams.amountIn == msg.value, "amountIn");
        require(swapParams.zeroForOne, "direction");
        require(swapParams.poolKey.currency0 == address(0), "native");
        require(swapParams.poolKey.fee == 3000 && swapParams.poolKey.tickSpacing == 60, "pool");
        require(swapParams.poolKey.hooks == address(0), "hooks");
        require(swapParams.minHopPriceX36 == 0, "price floor");
        if (payout < swapParams.amountOutMinimum) revert("slip");
        if (attacker != address(0)) {
            (bool ok,) = attacker.call{value: 0.01 ether}(
                abi.encodeWithSelector(ReenterProbe.poke.selector, msg.sender, swapParams.amountOutMinimum)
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

contract ReenterProbe {
    bool public entered;
    bool public blocked;

    function poke(address helper, uint256 minUsdcOut) external payable {
        try HypeSwap(payable(helper)).swap{value: msg.value}(minUsdcOut, block.timestamp + 1 days) {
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

contract HypeSwapTest is Test {
    uint256 constant UNIT = 1e6;
    bytes32 constant NATIVE_POOL = 0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc;

    MockUsdc usdc;
    PolysiumExchange ex;
    MockRouter router;
    FeeReserve reserve;
    HypeSwap swapper;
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
        swapper = new HypeSwap(address(usdc), address(router), address(reserve), address(this));
        probe = new ReenterProbe();
        vm.deal(alice, 10 ether);
        vm.deal(bob, 10 ether);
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
        assertEq(swapper.nativeUsdcPoolId(0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65), NATIVE_POOL);
        assertEq(swapper.MAX_FEE_BPS(), 100);
        assertEq(swapper.owner(), address(this));
    }

    function test_slippageRevertsAndReturnsHype() public {
        router.setPayout(1 * UNIT);
        uint256 before = alice.balance;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSignature("Error(string)", "slip"));
        swapper.swap{value: 1 ether}(2 * UNIT, block.timestamp + 10 minutes);
        assertEq(alice.balance, before);
        assertEq(usdc.balanceOf(address(swapper)), 0);
        assertEq(usdc.balanceOf(address(reserve)), 0);
        assertEq(usdc.balanceOf(alice), 0);
    }

    function test_feeCapIsTimelockedAndFullFeeGoesToReserve() public {
        vm.expectRevert(HypeSwap.FeeTooHigh.selector);
        swapper.proposeFeeBps(101);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        swapper.proposeFeeBps(100);

        swapper.proposeFeeBps(100);
        vm.expectRevert(HypeSwap.TooEarly.selector);
        swapper.applyFeeBps();
        vm.warp(block.timestamp + swapper.CHANGE_DELAY());
        swapper.applyFeeBps();
        assertEq(swapper.feeBps(), 100);

        vm.expectRevert(HypeSwap.NotAContract.selector);
        swapper.proposeFeeReserve(bob);
        vm.expectRevert(HypeSwap.NotAContract.selector);
        swapper.proposeFeeReserve(address(this));

        router.setPayout(10_000 * UNIT);
        router.setKeep(0.2 ether);
        uint256 hypeBefore = alice.balance;
        vm.prank(alice);
        swapper.swap{value: 1 ether}(10_000 * UNIT, block.timestamp + 10 minutes);

        assertEq(usdc.balanceOf(address(reserve)), 100 * UNIT);
        assertEq(usdc.balanceOf(alice), 9_900 * UNIT);
        assertEq(usdc.balanceOf(address(swapper)), 0);
        assertEq(address(swapper).balance, 0);
        assertEq(alice.balance, hypeBefore - 0.2 ether);
        assertEq(ex.walletCost(0, address(swapper)), 0);
    }

    function test_defaultFeeIsThirtyBipsAndCancelWorks() public {
        assertEq(swapper.feeBps(), 30);
        swapper.proposeFeeBps(50);
        swapper.cancelFeeBps();
        vm.warp(block.timestamp + swapper.CHANGE_DELAY());
        vm.expectRevert(HypeSwap.NothingPending.selector);
        swapper.applyFeeBps();
        assertEq(swapper.feeBps(), 30);

        router.setPayout(1_000 * UNIT);
        vm.prank(alice);
        swapper.swap{value: 1 ether}(1_000 * UNIT, block.timestamp + 10 minutes);
        assertEq(usdc.balanceOf(address(reserve)), 3 * UNIT);
        assertEq(usdc.balanceOf(alice), 997 * UNIT);
    }

    function test_reserveChangeWaitsOutTheDelay() public {
        FeeReserve next = new FeeReserve(address(usdc), address(this));
        swapper.proposeFeeReserve(address(next));
        vm.expectRevert(HypeSwap.TooEarly.selector);
        swapper.applyFeeReserve();
        vm.warp(block.timestamp + 2 days - 1);
        vm.expectRevert(HypeSwap.TooEarly.selector);
        swapper.applyFeeReserve();
        vm.warp(block.timestamp + 1);
        swapper.applyFeeReserve();
        assertEq(swapper.feeReserve(), address(next));
    }

    function test_ownershipIsTwoStep() public {
        swapper.transferOwnership(alice);
        assertEq(swapper.owner(), address(this));
        assertEq(swapper.pendingOwner(), alice);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        swapper.acceptOwnership();
        vm.prank(alice);
        swapper.acceptOwnership();
        assertEq(swapper.owner(), alice);
        assertEq(swapper.pendingOwner(), address(0));
    }

    function test_reentrancyFromTheRouterIsRejected() public {
        router.setAttacker(address(probe));
        router.setPayout(5 * UNIT);
        vm.prank(alice);
        swapper.swap{value: 1 ether}(5 * UNIT, block.timestamp + 10 minutes);
        assertTrue(probe.blocked());
        assertFalse(probe.entered());
        assertEq(router.calls(), 1);
        assertEq(usdc.balanceOf(address(swapper)), 0);
        assertEq(usdc.balanceOf(alice), 5 * UNIT - (5 * UNIT * 30) / 10_000);
    }

    function test_leftoverHypeIsRefundedAndUsdcGoesToTheCaller() public {
        router.setPayout(5 * UNIT);
        router.setKeep(0.25 ether);
        uint256 hypeBefore = alice.balance;
        vm.prank(alice);
        swapper.swap{value: 1 ether}(4 * UNIT, block.timestamp + 10 minutes);

        uint256 fee = (5 * UNIT * 30) / 10_000;
        assertEq(fee, 15_000);
        assertEq(usdc.balanceOf(address(reserve)), fee);
        assertEq(usdc.balanceOf(alice), 5 * UNIT - fee);
        assertEq(usdc.balanceOf(address(swapper)), 0);
        assertEq(address(swapper).balance, 0);
        assertEq(alice.balance, hypeBefore - 0.25 ether);
    }

    function test_expiredDeadlineDoesNotCallTheRouter() public {
        router.setPayout(5 * UNIT);
        vm.prank(alice);
        vm.expectRevert(HypeSwap.Expired.selector);
        swapper.swap{value: 1 ether}(1 * UNIT, block.timestamp - 1);
        assertEq(router.calls(), 0);
        assertEq(alice.balance, 10 ether);
    }

    function test_eachTraderBuysAgainstTheirOwnWalletCap() public {
        uint256 id = _market();
        ex.setWalletCap(3 * UNIT);
        router.setPayout(3 * UNIT);

        vm.prank(alice);
        swapper.swap{value: 1 ether}(3 * UNIT, block.timestamp + 10 minutes);
        vm.prank(bob);
        swapper.swap{value: 1 ether}(3 * UNIT, block.timestamp + 10 minutes);

        uint256 net = 3 * UNIT - (3 * UNIT * 30) / 10_000;
        assertEq(usdc.balanceOf(alice), net);
        assertEq(usdc.balanceOf(bob), net);
        assertGt(net, 2 * UNIT);

        vm.startPrank(alice);
        usdc.approve(address(ex), 2 * UNIT);
        ex.buy(id, 0, 2 * UNIT, 0);
        vm.stopPrank();

        vm.startPrank(bob);
        usdc.approve(address(ex), 2 * UNIT);
        ex.buy(id, 0, 2 * UNIT, 0);
        vm.stopPrank();

        assertEq(ex.walletCost(id, address(swapper)), 0);
        assertEq(ex.walletCost(id, alice), 2 * UNIT);
        assertEq(ex.walletCost(id, bob), 2 * UNIT);
        assertGt(ex.balanceOf(ex.tokenId(id, 0), alice), 0);
        assertGt(ex.balanceOf(ex.tokenId(id, 0), bob), 0);
    }

    function test_forwardWaitsTwoDays() public {
        usdc.mint(address(reserve), 8 * UNIT);
        vm.expectRevert(FeeReserve.NotAContract.selector);
        reserve.proposeForward(bob);

        FeeReserve next = new FeeReserve(address(usdc), address(this));
        reserve.proposeForward(address(next));
        vm.expectRevert(FeeReserve.TooEarly.selector);
        reserve.applyForward();
        vm.warp(block.timestamp + reserve.CHANGE_DELAY() - 1);
        vm.expectRevert(FeeReserve.TooEarly.selector);
        reserve.applyForward();
        vm.warp(block.timestamp + 1);
        reserve.applyForward();
        assertEq(usdc.balanceOf(address(reserve)), 0);
        assertEq(usdc.balanceOf(address(next)), 8 * UNIT);
        assertEq(usdc.balanceOf(bob), 0);
        assertEq(reserve.CHANGE_DELAY(), swapper.CHANGE_DELAY());
    }

    function test_renounceOwnershipReverts() public {
        vm.expectRevert(HypeSwap.RenounceDisabled.selector);
        swapper.renounceOwnership();
        assertEq(swapper.owner(), address(this));

        vm.expectRevert(FeeReserve.RenounceDisabled.selector);
        reserve.renounceOwnership();
        assertEq(reserve.owner(), address(this));
    }
}

contract HypeSwapForkTest is Test {
    uint256 constant UNIT = 1e6;
    address constant EXCHANGE = 0x0888F39239835BC91EC82A70f74DD6DfF9A073fE;
    address constant ROUTER = 0xA13f7611115752DEB2B13813BDDE16A5073e4b45;
    address constant QUOTER = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;

    function testFork_swapThenUserBuysOnTheirOwnWallet() public {
        vm.createSelectFork(vm.rpcUrl("elysium"));
        FeeReserve reserve = new FeeReserve(USDC, address(this));
        HypeSwap swapper = new HypeSwap(USDC, ROUTER, address(reserve), address(this));
        assertEq(swapper.nativeUsdcPoolId(USDC), bytes32(0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc));

        uint256 hypeIn = 0.05 ether;
        (uint256 quoted,) = IQuoter(QUOTER).quoteExactInputSingle(
            IQuoter.QuoteExactSingleParams({
                poolKey: IQuoter.PoolKey({
                    currency0: address(0), currency1: USDC, fee: 3000, tickSpacing: 60, hooks: address(0)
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
        uint256 minOut = (quoted * 995) / 1000;

        vm.prank(alice);
        swapper.swap{value: hypeIn}(minOut, block.timestamp + 10 minutes);

        assertGt(IUsdc(USDC).balanceOf(alice), 1 * UNIT);
        assertEq(IUsdc(USDC).balanceOf(address(swapper)), 0);
        assertEq(address(swapper).balance, 0);
        assertGe(IUsdc(USDC).balanceOf(address(reserve)), (minOut * 30) / 10_000);

        PolysiumExchange ex = PolysiumExchange(EXCHANGE);
        vm.startPrank(alice);
        IUsdc(USDC).approve(EXCHANGE, 1 * UNIT);
        ex.buy(0, 0, 1 * UNIT, 1);
        vm.stopPrank();

        assertGt(ex.balanceOf(ex.tokenId(0, 0), alice), 0);
        assertEq(ex.balanceOf(ex.tokenId(0, 0), address(swapper)), 0);
        assertEq(ex.walletCost(0, address(swapper)), 0);
        assertEq(ex.walletCost(0, alice), 1 * UNIT);
    }
}

interface IUsdc {
    function balanceOf(address account) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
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
