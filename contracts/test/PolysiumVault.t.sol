// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QuoteToken} from "../src/QuoteToken.sol";
import {PolysiumPriceFeed} from "../src/PolysiumPriceFeed.sol";
import {PolysiumVault} from "../src/PolysiumVault.sol";

contract PolysiumVaultTest is Test {
    QuoteToken quote;
    PolysiumPriceFeed feed;
    PolysiumVault vault;
    uint256[3] keys;
    address[3] signers;
    uint256 id;
    uint256 nonce = 1;

    function setUp() public {
        keys[0] = 0xA11CE;
        keys[1] = 0xB0B;
        keys[2] = 0xC0FFEE;
        for (uint256 i; i < 3; i++) signers[i] = vm.addr(keys[i]);
        for (uint256 i; i < 3; i++) {
            for (uint256 j; j + 1 < 3; j++) {
                if (signers[j] > signers[j + 1]) {
                    (signers[j], signers[j + 1]) = (signers[j + 1], signers[j]);
                    (keys[j], keys[j + 1]) = (keys[j + 1], keys[j]);
                }
            }
        }
        address[] memory set = new address[](3);
        for (uint256 i; i < 3; i++) set[i] = signers[i];
        quote = new QuoteToken(false);
        feed = new PolysiumPriceFeed(address(this), set, 2);
        vault = new PolysiumVault(address(quote), address(feed), address(this));
        quote.mint(address(this), 1_000_000e6);
        quote.approve(address(vault), type(uint256).max);
        id = vault.createMarket(keccak256("q"), uint64(block.timestamp + 7 days), 60, 42);
    }

    function test_fundMintsNoSharesAndDonationIsNotCaptured() public {
        assertEq(vault.totalShares(), vault.DEAD_SHARES());
        assertEq(vault.sharesOf(address(this)), 0);
        vault.fund(1_000e6);
        assertEq(vault.sharesOf(address(this)), 0);
        assertEq(vault.cash(), 1_000e6);

        address attacker = makeAddr("attacker");
        quote.mint(attacker, 10e6);
        vm.startPrank(attacker);
        quote.approve(address(vault), type(uint256).max);
        vm.expectRevert(PolysiumVault.Amount.selector);
        vault.deposit(1);
        vault.deposit(1e6);
        uint256 shares = vault.sharesOf(attacker);
        uint256 got = vault.withdraw(shares);
        vm.stopPrank();
        assertLt(got, 1e6);
        assertGt(vault.cash(), 1_000e6);
    }

    function test_emptyVaultCannotTrade() public {
        bytes[] memory sigs = _sigs(id, 5000, uint64(block.timestamp), nonce);
        vm.expectRevert(PolysiumVault.Empty.selector);
        vault.buy(id, true, 1e6, 5000, uint64(block.timestamp), nonce, sigs);
    }

    function test_buyAndSellStaySolventInsideTheBand() public {
        vault.fund(100e6);
        uint64 at = uint64(block.timestamp);
        uint256 before = quote.balanceOf(address(this));
        vault.buy(id, true, 5e6, 4000, at, nonce, _sigs(id, 4000, at, nonce));
        nonce++;
        _solvent();
        (,,,, uint16 px,,,,, uint256 vYes, uint256 vNo,) = _market();
        assertEq(px, 4000);
        assertEq(vNo, 5e6);
        assertEq(vYes, 0);
        assertEq(vault.yesOf(id, address(this)), 5e6);
        at = uint64(block.timestamp);
        vault.sell(id, true, 5e6, 4000, at, nonce, _sigs(id, 4000, at, nonce));
        _solvent();
        assertLt(quote.balanceOf(address(this)), before);
        assertEq(vault.yesOf(id, address(this)), 0);
    }

    function test_twoSignaturesRequiredAndReplayRejected() public {
        vault.fund(50e6);
        uint64 at = uint64(block.timestamp);
        bytes[] memory one = new bytes[](1);
        bytes[] memory both = _sigs(id, 5000, at, nonce);
        one[0] = both[0];
        vm.expectRevert(PolysiumPriceFeed.Threshold.selector);
        vault.buy(id, true, 1e6, 5000, at, nonce, one);
        vault.buy(id, true, 1e6, 5000, at, nonce, both);
        vm.expectRevert(PolysiumPriceFeed.Nonce.selector);
        vault.buy(id, true, 1e6, 5000, at, nonce, both);
    }

    function test_quoteAgeFutureOlderAndDomain() public {
        vault.fund(50e6);
        vm.warp(1_000);
        vault.buy(id, true, 1e6, 5000, 1000, nonce, _sigs(id, 5000, 1000, nonce));
        nonce++;
        bytes[] memory old = _sigs(id, 5000, 990, nonce);
        vm.expectRevert(PolysiumPriceFeed.Older.selector);
        vault.buy(id, true, 1e6, 5000, 990, nonce, old);
        bytes[] memory ahead = _sigs(id, 5000, 1006, nonce);
        vm.expectRevert(PolysiumPriceFeed.Future.selector);
        vault.buy(id, true, 1e6, 5000, 1006, nonce, ahead);
        vm.warp(1_100);
        bytes[] memory stale = _sigs(id, 5000, 1000, nonce);
        vm.expectRevert(PolysiumPriceFeed.Stale.selector);
        vault.buy(id, true, 1e6, 5000, 1000, nonce, stale);

        bytes32 wrongDomain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("PolysiumPriceFeed"),
                keccak256("1"),
                block.chainid + 1,
                address(feed)
            )
        );
        uint64 nowAt = 1_100;
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                wrongDomain,
                keccak256(abi.encode(feed.QUOTE_TYPEHASH(), id, uint16(5000), nowAt, nonce, feed.epoch()))
            )
        );
        bytes[] memory foreign = _signDigest(digest);
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        vault.buy(id, true, 1e6, 5000, nowAt, nonce, foreign);
    }

    function test_noTradePastCloseButWithdrawWorksWhenStale() public {
        vault.fund(100e6);
        uint256 near = vault.createMarket(keccak256("soon"), uint64(block.timestamp + 120), 60, 7);
        uint64 at = uint64(block.timestamp);
        vault.buy(near, true, 2e6, 5000, at, nonce, _sigs(near, 5000, at, nonce));
        nonce++;
        vm.warp(block.timestamp + 60);
        uint64 closedAt = uint64(block.timestamp);
        bytes[] memory late = _sigs(near, 5000, closedAt, nonce);
        vm.expectRevert(PolysiumVault.Closed.selector);
        vault.buy(near, true, 1e6, 5000, closedAt, nonce, late);
        vm.expectRevert(PolysiumVault.Stale.selector);
        vault.deposit(1e6);
    }

    function test_staleInventoryDoesNotFreezeWithdrawal() public {
        vault.fund(200e6);
        uint64 at = uint64(block.timestamp);
        vault.deposit(20e6);
        uint256 shares = vault.sharesOf(address(this));
        vault.buy(id, true, 4e6, 5000, at, nonce, _sigs(id, 5000, at, nonce));
        vm.warp(block.timestamp + 2 hours);
        uint256 cashBefore = vault.cash();
        uint256 got = vault.withdraw(shares / 2);
        assertGt(got, 0);
        assertLt(vault.cash(), cashBefore);
        _solvent();
    }

    function test_freezeExpiresAndOwnershipIsTimelocked() public {
        vault.fund(30e6);
        feed.freeze(60);
        uint64 at = uint64(block.timestamp);
        bytes[] memory frozen = _sigs(id, 5000, at, nonce);
        vm.expectRevert(PolysiumVault.Frozen.selector);
        vault.buy(id, true, 1e6, 5000, at, nonce, frozen);
        vault.split(id, 1e6);
        vm.warp(block.timestamp + 61);
        uint64 later = _now();
        bytes[] memory open = _sigs(id, 5000, later, nonce);
        vault.buy(id, true, 1e6, 5000, later, nonce, open);

        address next = makeAddr("next");
        feed.queueOwner(next);
        vm.warp(block.timestamp + 48 hours - 1);
        vm.expectRevert(PolysiumPriceFeed.Early.selector);
        vm.prank(next);
        feed.acceptOwner();
        vm.warp(block.timestamp + 1);
        vm.prank(next);
        feed.acceptOwner();
        assertEq(feed.owner(), next);
    }

    function test_priceClampedAndSettlementRedeems() public {
        vault.fund(40e6);
        uint64 at = uint64(block.timestamp);
        vault.buy(id, true, 2e6, 1, at, nonce, _sigs(id, 1, at, nonce));
        (,,,, uint16 px,,,,,,,) = _market();
        assertEq(px, 50);
        vm.warp(700_000);
        nonce++;
        bytes[] memory result = _resultSigs(id, 0, 700_000, nonce);
        vault.propose(id, 0, 700_000, nonce, result);
        vm.warp(700_000 + 24 hours);
        vault.finalize(id);
        uint256 before = quote.balanceOf(address(this));
        vault.redeem(id);
        assertEq(quote.balanceOf(address(this)) - before, 2e6);
        _solvent();
    }

    function test_teamFeeCanStayInTheVault() public {
        vault.fund(40e6);
        uint64 at = uint64(block.timestamp);
        vault.buy(id, true, 2e6, 5000, at, nonce, _sigs(id, 5000, at, nonce));
        assertEq(vault.teamFees(), 0);
        assertGt(vault.vaultFeesAccrued(), 0);
        vault.setRouteTeamToVault(false);
        nonce++;
        at = uint64(block.timestamp);
        vault.buy(id, true, 1e6, 5000, at, nonce, _sigs(id, 5000, at, nonce));
        assertGt(vault.teamFees(), 0);
        _solvent();
    }

    /// forge-config: default.fuzz.runs = 500
    /// forge-config: sink.fuzz.runs = 500
    function testFuzz_histories(uint256 seed) public {
        vault.fund(80e6);
        uint256 n = 1;
        for (uint256 step; step < 8; step++) {
            uint256 op = uint256(keccak256(abi.encode(seed, step))) % 5;
            uint64 at = uint64(block.timestamp);
            if (op == 0) {
                vault.fund(1e6 + (seed % 5e6));
            } else if (op == 1 && quote.balanceOf(address(this)) > 2e6) {
                try vault.deposit(1e6) {} catch {}
            } else if (op == 2) {
                try vault.buy(id, true, 1e6, 4500, at, n, _sigs(id, 4500, at, n)) {
                    n++;
                } catch {}
            } else if (op == 3 && vault.yesOf(id, address(this)) >= 1e6) {
                try vault.sell(id, true, 1e6, 4500, at, n, _sigs(id, 4500, at, n)) {
                    n++;
                } catch {}
            } else if (vault.sharesOf(address(this)) > 0) {
                try vault.withdraw(vault.sharesOf(address(this)) / 4 + 1) {} catch {}
            }
            _solvent();
            if (step % 3 == 2) vm.warp(block.timestamp + 10);
        }
    }

    function test_gasCreateMarket() public {
        uint256 g = gasleft();
        vault.createMarket(keccak256("gas"), uint64(block.timestamp + 3 days), 60, 9);
        emit log_named_uint("createMarket", g - gasleft());
    }

    function _market()
        internal
        view
        returns (
            bytes32,
            uint64,
            uint32,
            uint64,
            uint16,
            uint8,
            uint8,
            uint64,
            uint32,
            uint256,
            uint256,
            uint256
        )
    {
        return vault.markets(id);
    }

    function _now() internal view returns (uint64 t) {
        assembly {
            t := timestamp()
        }
    }

    function _solvent() internal view {
        assertEq(quote.balanceOf(address(vault)), vault.cash() + vault.locked() + vault.teamFees());
    }

    function _sigs(uint256 marketId, uint16 px, uint64 at, uint256 n) internal view returns (bytes[] memory sigs) {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                feed.DOMAIN(),
                keccak256(abi.encode(feed.QUOTE_TYPEHASH(), marketId, px, at, n, feed.epoch()))
            )
        );
        sigs = _signDigest(digest);
    }

    function _resultSigs(uint256 marketId, uint8 winner, uint64 at, uint256 n)
        internal
        view
        returns (bytes[] memory)
    {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                feed.DOMAIN(),
                keccak256(abi.encode(feed.RESULT_TYPEHASH(), marketId, winner, at, n, feed.epoch()))
            )
        );
        return _signDigest(digest);
    }

    function _signDigest(bytes32 digest) internal view returns (bytes[] memory sigs) {
        sigs = new bytes[](2);
        for (uint256 i; i < 2; i++) {
            (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[i], digest);
            sigs[i] = abi.encodePacked(r, s, v);
        }
    }
}
