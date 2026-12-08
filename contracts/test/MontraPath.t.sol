// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {VaultFeeSink} from "../src/VaultFeeSink.sol";

interface IHook {
    function recipientOf(bytes32 poolId) external view returns (address);
    function owner() external view returns (address);
    function claim(bytes32 poolId, address to) external returns (uint256);
    function updateRecipient(bytes32 poolId, address next) external;
}

contract PullUsdc {
    uint256 public got;

    function fund(uint256 amount) external {
        (bool ok, bytes memory data) = address(0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65).call(
            abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), amount)
        );
        require(ok && (data.length == 0 || abi.decode(data, (bool))), "pull");
        got += amount;
    }
}

/// @notice Receives HYPE and writes storage, so a 2300-gas stipend fails.
contract GasHog {
    uint256 public hits;
    receive() external payable {
        hits = msg.value;
    }
}

/// @dev Fork probe of the live Montra hook. Run with the default forge profile.
contract MontraPathTest is Test {
    address constant HOOK = 0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC;
    bytes32 constant POOL = 0x11f3eacb925fd8374caf39c800482f4e6c3986f03b789ffa0fe64310c3a49921;
    address constant RECIPIENT = 0xD53AAB1d44D3b7FC39C76e71E7Abf2fe05FF3c0a;
    address constant HOOK_OWNER = 0x21219961aE9c7eBC2733a371d8b1acd66b003cf4;
    address constant SINK = 0x2443C738edacFC4d6Df06ff50C50d34Ed83A00CE;

    function setUp() public {
        vm.createSelectFork(vm.rpcUrl("elysium"));
    }

    function test_claimAndRecipientRules() public {
        IHook hook = IHook(HOOK);
        console2.log("recipient", hook.recipientOf(POOL));
        console2.log("owner", hook.owner());

        address stranger = makeAddr("stranger");
        vm.deal(stranger, 1 ether);

        console2.log("stranger->self", _tryClaim(stranger, stranger));
        console2.log("stranger->recipient", _tryClaim(stranger, RECIPIENT));
        console2.log("stranger->sink", _tryClaim(stranger, SINK));
        console2.log("recipient->sink", _tryClaim(RECIPIENT, SINK));

        console2.log("stranger update", _tryUpdate(stranger, SINK));
        console2.log("recipient update", _tryUpdate(RECIPIENT, SINK));
        console2.log("owner update", _tryUpdate(HOOK_OWNER, SINK));
        console2.log("recipient after", hook.recipientOf(POOL));
    }

    function test_pushReachesContractAndGas() public {
        IHook hook = IHook(HOOK);
        GasHog hog = new GasHog();
        uint256 before = address(hog).balance;
        uint256 paid = _tryClaim(RECIPIENT, address(hog));
        console2.log("paid to hog", paid);
        console2.log("hog balance delta", address(hog).balance - before);
        console2.log("hog storage", hog.hits());

        uint256 sinkBefore = SINK.balance;
        uint256 paidSink = _tryClaim(RECIPIENT, SINK);
        console2.log("paid to sink", paidSink);
        console2.log("sink delta", SINK.balance - sinkBefore);
    }

    function test_fork_sinkPullsThenSwaps() public {
        VaultFeeSink sink = new VaultFeeSink(0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd);
        vm.prank(RECIPIENT);
        IHook(HOOK).updateRecipient(POOL, address(sink));
        uint256 before = address(sink).balance;
        uint256 got = sink.claimMontra(POOL);
        assertGt(got, 0);
        assertEq(address(sink).balance - before, got);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert();
        IHook(HOOK).claim(POOL, address(sink));

        PullUsdc pull = new PullUsdc();
        vm.startPrank(0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd);
        sink.queueVault(address(pull));
        sink.applyVault();
        vm.stopPrank();
        vm.deal(address(sink), 0.2 ether);
        sink.swapAndFund(address(0), 0.1 ether);
        assertGt(pull.got(), 5e6);
        console2.log("swapped usdc", pull.got());
    }

    function _tryClaim(address caller, address to) internal returns (uint256) {
        vm.prank(caller);
        try IHook(HOOK).claim(POOL, to) returns (uint256 amount) {
            console2.log("  ok from", caller);
            return amount;
        } catch (bytes memory err) {
            console2.log("  revert from");
            console2.logBytes(err);
            return 0;
        }
    }

    function _tryUpdate(address caller, address next) internal returns (uint256) {
        vm.prank(caller);
        try IHook(HOOK).updateRecipient(POOL, next) {
            return 1;
        } catch (bytes memory err) {
            console2.logBytes(err);
            return 0;
        }
    }
}
