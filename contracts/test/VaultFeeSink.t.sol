// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {VaultFeeSink} from "../src/VaultFeeSink.sol";

contract MockMontra {
    function claim(bytes32, address to) external returns (uint256) {
        (bool ok,) = to.call{value: 0.2 ether}("");
        require(ok, "pay");
        return 0.2 ether;
    }

    function collect(address to, uint256 amount) external returns (uint256) {
        (bool ok,) = to.call{value: amount}("");
        require(ok, "pay");
        return amount;
    }
}

library Addr {
    address internal constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address internal constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    address internal constant ROUTER = 0x2d01411773c8C24805306E89A41F7855C3c4Fe65;
    address internal constant CANONICAL_POOL = 0xDa1D723b149736fD1D33373D5596612070c9eFBc;
    address internal constant FACTORY = 0x1707327F626496A7b5b3872e7E4d2879Df7d7a9f;
    address internal constant MONTRA = 0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC;
}

contract MockERC20 {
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
        return _move(msg.sender, to, amount);
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            require(allowed >= amount, "allowance");
            allowance[from][msg.sender] = allowed - amount;
        }
        return _move(from, to, amount);
    }

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
    }

    function _move(address from, address to, uint256 amount) internal returns (bool) {
        require(balanceOf[from] >= amount, "balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract MockPool {
    int56 public c0;
    int56 public c1;
    address public token0;
    address public token1;

    function set(int56 a, int56 b, address t0, address t1) external {
        c0 = a;
        c1 = b;
        token0 = t0;
        token1 = t1;
    }

    function observe(uint32[] calldata)
        external
        view
        returns (int56[] memory ticks, uint160[] memory liq)
    {
        ticks = new int56[](2);
        ticks[0] = c0;
        ticks[1] = c1;
        liq = new uint160[](2);
    }
}

contract MockFactory {
    address public pool;

    function setPool(address p) external {
        pool = p;
    }

    function getPool(address, address, uint24) external view returns (address) {
        return pool;
    }
}

/// @dev Matches ISwapRouter02.ExactInputSingleParams so the selector is 0x04e45aaf.
struct VaultFeeSinkExact {
    address tokenIn;
    address tokenOut;
    uint24 fee;
    address recipient;
    uint256 amountIn;
    uint256 amountOutMinimum;
    uint160 sqrtPriceLimitX96;
}

contract RouterImpl {
    uint256 public absoluteOut;
    address public divertTo;
    address public lastRecipient;
    address public lastTokenIn;
    uint24 public lastFee;

    function setOut(uint256 out) external {
        absoluteOut = out;
    }

    function setDivert(address to) external {
        divertTo = to;
    }

    function exactInputSingle(VaultFeeSinkExact calldata p) external returns (uint256) {
        lastRecipient = p.recipient;
        lastTokenIn = p.tokenIn;
        lastFee = p.fee;
        require(MockERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn), "pull");
        uint256 out = absoluteOut;
        require(out >= p.amountOutMinimum, "min");
        address to = divertTo == address(0) ? p.recipient : divertTo;
        MockERC20(p.tokenOut).mint(to, out);
        return out;
    }
}

contract PullVault {
    uint256 public got;
    address public lastFrom;

    function fund(uint256 amount) external {
        lastFrom = msg.sender;
        require(MockERC20(Addr.USDC).transferFrom(msg.sender, address(this), amount), "pull");
        got += amount;
    }
}

contract RealPullVault {
    uint256 public got;

    function fund(uint256 amount) external {
        (bool ok, bytes memory data) = Addr.USDC.call(
            abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), amount)
        );
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "pull");
        got += amount;
    }
}

contract NoopVault {
    function fund(uint256) external pure {}
}

contract ReenterVault {
    VaultFeeSink sink;
    bool public hit;

    constructor(VaultFeeSink sink_) {
        sink = sink_;
    }

    function fund(uint256) external {
        hit = true;
        sink.pushUsdc();
    }
}

contract VaultFeeSinkTest is Test {
    address constant SETTER = 0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd;
    uint256 constant TICK = 235437;
    uint256 constant FAIR_1_HYPE = 59650243;

    VaultFeeSink sink;
    RouterImpl router;
    MockPool canonical;
    MockPool otherPool;
    MockFactory factory;
    MockERC20 other;

    function setUp() public {
        sink = new VaultFeeSink(SETTER);
        MockERC20 tokenImpl = new MockERC20();
        vm.etch(Addr.USDC, address(tokenImpl).code);
        vm.etch(Addr.WHYPE, address(tokenImpl).code);

        router = new RouterImpl();
        vm.etch(Addr.ROUTER, address(router).code);

        canonical = new MockPool();
        vm.etch(Addr.CANONICAL_POOL, address(canonical).code);
        MockPool(Addr.CANONICAL_POOL).set(0, int56(int256(TICK * 1800)), Addr.USDC, Addr.WHYPE);

        otherPool = new MockPool();
        factory = new MockFactory();
        vm.etch(Addr.FACTORY, address(factory).code);
        other = new MockERC20();
    }

    function test_receivesHypeBeforeVaultAndCannotSend() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(sink).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(sink).balance, 1 ether);

        (bool dataOk,) = address(sink).call{value: 1}(hex"1234");
        assertFalse(dataOk);

        vm.expectRevert(VaultFeeSink.VaultNotSet.selector);
        sink.pushUsdc();
        vm.expectRevert(VaultFeeSink.VaultNotSet.selector);
        sink.swapAndFund(address(0), 0.1 ether);
        assertEq(address(sink).balance, 1 ether);
    }

    function test_setterQueuesThenAppliesAndCanChange() public {
        PullVault firstVault = new PullVault();
        vm.expectRevert(VaultFeeSink.NotSetter.selector);
        sink.queueVault(address(firstVault));

        vm.startPrank(SETTER);
        sink.queueVault(address(firstVault));
        sink.applyVault();
        vm.stopPrank();
        assertEq(sink.vault(), address(firstVault));

        PullVault second = new PullVault();
        vm.startPrank(SETTER);
        sink.queueVault(address(second));
        sink.applyVault();
        vm.stopPrank();
        assertEq(sink.vault(), address(second));

        VaultFeeSink fresh = new VaultFeeSink(SETTER);
        vm.startPrank(SETTER);
        vm.expectRevert(VaultFeeSink.BadVault.selector);
        fresh.queueVault(address(0xBEEF));
        vm.expectRevert(VaultFeeSink.BadVault.selector);
        fresh.queueVault(Addr.ROUTER);
        vm.stopPrank();
    }

    function test_pushUsdcOnlyToVault() public {
        PullVault vault = _setVault();
        MockERC20(Addr.USDC).mint(address(sink), 25e6);
        sink.pushUsdc();
        assertEq(vault.got(), 25e6);
        assertEq(vault.lastFrom(), address(sink));
        assertEq(MockERC20(Addr.USDC).balanceOf(address(sink)), 0);
        assertEq(MockERC20(Addr.USDC).balanceOf(address(vault)), 25e6);
        assertEq(MockERC20(Addr.USDC).allowance(address(sink), address(vault)), 0);

        address attacker = makeAddr("attacker");
        vm.prank(attacker);
        vm.expectRevert();
        MockERC20(Addr.USDC).transferFrom(address(sink), attacker, 1);
    }

    function test_noopVaultCannotTakeUsdc() public {
        NoopVault noop = new NoopVault();
        vm.startPrank(SETTER);
        sink.queueVault(address(noop));
        sink.applyVault();
        vm.stopPrank();
        MockERC20(Addr.USDC).mint(address(sink), 10e6);
        vm.expectRevert(VaultFeeSink.NotFunded.selector);
        sink.pushUsdc();
        assertEq(MockERC20(Addr.USDC).balanceOf(address(sink)), 10e6);
        assertEq(MockERC20(Addr.USDC).balanceOf(address(noop)), 0);
    }

    function test_reenterPushReverts() public {
        ReenterVault bad = new ReenterVault(sink);
        vm.startPrank(SETTER);
        sink.queueVault(address(bad));
        sink.applyVault();
        vm.stopPrank();
        MockERC20(Addr.USDC).mint(address(sink), 10e6);
        vm.expectRevert(VaultFeeSink.Reentrancy.selector);
        sink.pushUsdc();
        assertEq(MockERC20(Addr.USDC).balanceOf(address(sink)), 10e6);
        assertEq(MockERC20(Addr.USDC).balanceOf(address(bad)), 0);
    }

    function test_previewMatchesTickMath() public view {
        (uint256 fair, uint256 minOut) = sink.preview(address(0), 1 ether);
        assertEq(fair, FAIR_1_HYPE);
        assertEq(minOut, FAIR_1_HYPE * 9900 / 10_000);
    }

    function test_swapNativeFundsVaultAtMinOut() public {
        PullVault vault = _setVault();
        uint256 minOut = FAIR_1_HYPE * 9900 / 10_000;
        RouterImpl(Addr.ROUTER).setOut(minOut);
        vm.deal(address(sink), 1 ether);
        sink.swapAndFund(address(0), 1 ether);
        assertEq(vault.got(), minOut);
        assertEq(address(sink).balance, 0);
        assertEq(MockERC20(Addr.USDC).balanceOf(address(sink)), 0);
        assertEq(RouterImpl(Addr.ROUTER).lastRecipient(), address(sink));
        assertEq(RouterImpl(Addr.ROUTER).lastTokenIn(), Addr.WHYPE);
        assertEq(RouterImpl(Addr.ROUTER).lastFee(), 500);
        assertEq(MockERC20(Addr.WHYPE).allowance(address(sink), Addr.ROUTER), 0);
    }

    function test_swapRevertsBelowMinOutAndKeepsHype() public {
        _setVault();
        uint256 minOut = FAIR_1_HYPE * 9900 / 10_000;
        RouterImpl(Addr.ROUTER).setOut(minOut - 1);
        vm.deal(address(sink), 1 ether);
        vm.expectRevert(abi.encodeWithSignature("Error(string)", "min"));
        sink.swapAndFund(address(0), 1 ether);
        assertEq(address(sink).balance, 1 ether);
        assertEq(MockERC20(Addr.USDC).balanceOf(makeAddr("attacker")), 0);
    }

    function test_divertedUsdcReverts() public {
        _setVault();
        address attacker = makeAddr("attacker");
        RouterImpl(Addr.ROUTER).setOut(FAIR_1_HYPE);
        RouterImpl(Addr.ROUTER).setDivert(attacker);
        vm.deal(address(sink), 1 ether);
        vm.expectRevert(VaultFeeSink.Slippage.selector);
        sink.swapAndFund(address(0), 1 ether);
        assertEq(address(sink).balance, 1 ether);
        assertEq(MockERC20(Addr.USDC).balanceOf(attacker), 0);
    }

    function test_batchIntervalAndSize() public {
        _setVault();
        RouterImpl(Addr.ROUTER).setOut(FAIR_1_HYPE);
        vm.deal(address(sink), 20 ether);

        vm.expectRevert(VaultFeeSink.Batch.selector);
        sink.swapAndFund(address(0), 0.1 ether - 1);

        vm.expectRevert(VaultFeeSink.Batch.selector);
        sink.swapAndFund(address(0), 5 ether + 1);

        sink.swapAndFund(address(0), 1 ether);
        vm.expectRevert(VaultFeeSink.TooSoon.selector);
        sink.swapAndFund(address(0), 1 ether);

        vm.warp(block.timestamp + 15 minutes - 1);
        vm.expectRevert(VaultFeeSink.TooSoon.selector);
        sink.swapAndFund(address(0), 1 ether);

        vm.warp(block.timestamp + 1);
        sink.swapAndFund(address(0), 1 ether);
    }

    function test_whypeAlreadyHeldSwaps() public {
        PullVault vault = _setVault();
        RouterImpl(Addr.ROUTER).setOut(FAIR_1_HYPE);
        MockERC20(Addr.WHYPE).mint(address(sink), 1 ether);
        sink.swapAndFund(Addr.WHYPE, 1 ether);
        assertEq(vault.got(), FAIR_1_HYPE);
    }

    function test_usdcCannotBeSwapped() public {
        _setVault();
        MockERC20(Addr.USDC).mint(address(sink), 10e6);
        vm.expectRevert(VaultFeeSink.UsePush.selector);
        sink.swapAndFund(Addr.USDC, 10e6);
    }

    function test_otherTokenUsesItsPoolAndTickZero() public {
        PullVault vault = _setVault();
        otherPool.set(0, 0, address(other), Addr.USDC);
        MockFactory(Addr.FACTORY).setPool(address(otherPool));
        other.mint(address(sink), 10e6);
        RouterImpl(Addr.ROUTER).setOut(10e6);
        (uint256 fair, uint256 minOut) = sink.preview(address(other), 10e6);
        assertEq(fair, 10e6);
        assertEq(minOut, 10e6 * 9900 / 10_000);
        // Router pays `fair`, which clears minOut.
        sink.swapAndFund(address(other), 10e6);
        assertEq(vault.got(), 10e6);
        assertEq(RouterImpl(Addr.ROUTER).lastTokenIn(), address(other));
    }

    function test_otherTokenWithoutPoolStays() public {
        _setVault();
        other.mint(address(sink), 10e6);
        vm.expectRevert(VaultFeeSink.NoPool.selector);
        sink.swapAndFund(address(other), 10e6);
        assertEq(other.balanceOf(address(sink)), 10e6);
    }

    function test_claimMontraPaysTheSinkNotTheCaller() public {
        MockMontra montra = new MockMontra();
        vm.etch(Addr.MONTRA, address(montra).code);
        vm.deal(Addr.MONTRA, 1 ether);
        uint256 before = address(sink).balance;
        uint256 got = sink.claimMontra(bytes32("pool"));
        assertEq(got, 0.2 ether);
        assertEq(address(sink).balance - before, 0.2 ether);
        assertEq(Addr.MONTRA.balance, 0.8 ether);

        MockMontra splitter = new MockMontra();
        vm.deal(address(splitter), 1 ether);
        uint256 paid = sink.collectSplit(address(splitter), 0.25 ether);
        assertEq(paid, 0.25 ether);
        assertEq(address(sink).balance - before, 0.45 ether);
    }

    function test_setterHasNoSweep() public {
        vm.deal(address(sink), 2 ether);
        vm.prank(SETTER);
        (bool withdrawOk,) = address(sink).call(abi.encodeWithSignature("withdraw()"));
        assertFalse(withdrawOk);
        vm.prank(SETTER);
        (bool sweepOk,) = address(sink).call(abi.encodeWithSignature("sweep(address)", SETTER));
        assertFalse(sweepOk);
        vm.prank(SETTER);
        (bool rescueOk,) = address(sink).call(abi.encodeWithSignature("rescue(address,uint256)", Addr.USDC, 1));
        assertFalse(rescueOk);
        vm.prank(SETTER);
        (bool ownerOk,) = address(sink).call(abi.encodeWithSignature("transferOwnership(address)", SETTER));
        assertFalse(ownerOk);
        assertEq(address(sink).balance, 2 ether);
        assertEq(sink.SETTER(), SETTER);
    }

    function test_forkRealSwapWhenEnabled() public {
        if (vm.envOr("SINK_FORK", uint256(0)) == 0) return;
        vm.createSelectFork(vm.rpcUrl("elysium"));
        VaultFeeSink live = new VaultFeeSink(SETTER);
        RealPullVault vault = new RealPullVault();
        vm.startPrank(SETTER);
        live.queueVault(address(vault));
        live.applyVault();
        vm.stopPrank();
        vm.deal(address(live), 0.1 ether);
        (uint256 fair, uint256 minOut) = live.preview(address(0), 0.1 ether);
        assertGt(fair, 5e6);
        assertLt(fair, 8e6);
        assertEq(minOut, fair * 9900 / 10_000);
        live.swapAndFund(address(0), 0.1 ether);
        assertGe(vault.got(), minOut);
        assertLt(vault.got(), fair);
        assertEq(address(live).balance, 0);
    }

    function _setVault() internal returns (PullVault vault) {
        vault = new PullVault();
        vm.startPrank(SETTER);
        sink.queueVault(address(vault));
        sink.applyVault();
        vm.stopPrank();
    }
}
