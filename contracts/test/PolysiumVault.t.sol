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
        _arm(id, 0, 5000, uint64(block.timestamp + 20));
        vm.expectRevert(PolysiumVault.Empty.selector);
        vault.buy(id, true, 1e6);
    }

    function test_buyAndSellStaySolventInsideTheBand() public {
        vault.fund(100e6);
        uint256 before = quote.balanceOf(address(this));
        _arm(id, 0, 4000, uint64(block.timestamp + 20));
        vault.buy(id, true, 5e6);
        _solvent();
        (,,,, uint16 px,,,,, uint256 vYes, uint256 vNo,) = _market();
        assertEq(px, 4000);
        assertEq(vNo, 5e6);
        assertEq(vYes, 0);
        assertEq(vault.yesOf(id, address(this)), 5e6);
        _arm(id, 0, 4000, uint64(block.timestamp + 20));
        vault.sell(id, true, 5e6);
        _solvent();
        assertLt(quote.balanceOf(address(this)), before);
        assertEq(vault.yesOf(id, address(this)), 0);
    }

    function test_twoSignaturesRequiredAndReplayRejected() public {
        vault.fund(50e6);
        uint64 expiry = uint64(block.timestamp + 20);
        bytes[] memory both = _sigs(id, 0, 5000, expiry);
        bytes[] memory one = new bytes[](1);
        one[0] = both[0];
        vm.expectRevert(PolysiumPriceFeed.Threshold.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, one);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, both);
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, both);
    }

    function test_C01_quoteMustBindChainVaultMarketOutcomeAndExpiry() public {
        vault.fund(50e6);
        uint64 expiry = uint64(block.timestamp + 20);
        bytes[] memory wrongChain = _signQuote(block.chainid + 1, address(vault), id, 0, 5000, expiry, address(this));
        bytes[] memory wrongVault = _signQuote(block.chainid, address(0xBEEF), id, 0, 5000, expiry, address(this));
        bytes[] memory wrongMarket = _signQuote(block.chainid, address(vault), id + 9, 0, 5000, expiry, address(this));
        bytes[] memory wrongOutcome = _signQuote(block.chainid, address(vault), id, 1, 5000, expiry, address(this));
        bytes[] memory expired = _sigs(id, 0, 5000, uint64(block.timestamp - 1));
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, wrongChain);
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, wrongVault);
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, wrongMarket);
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, wrongOutcome);
        vm.expectRevert(PolysiumPriceFeed.Deadline.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, uint64(block.timestamp - 1), expired);
    }

    function test_H01_nonceIsContractManagedAndTakerIsCaller() public {
        vault.fund(50e6);
        uint64 expiry = uint64(block.timestamp + 20);
        bytes[] memory first = _sigs(id, 0, 5000, expiry);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, first);
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, expiry, first);

        address bob = makeAddr("bob");
        uint64 nextExpiry = uint64(block.timestamp + 20);
        bytes[] memory forAlice = _sigs(id, 0, 5000, nextExpiry);
        bytes[] memory tooLong = _sigs(id, 0, 5000, uint64(block.timestamp + 2 days));
        vm.expectRevert(PolysiumPriceFeed.BadSig.selector);
        vm.prank(bob);
        feed.acceptQuote(address(vault), id, 0, 5000, nextExpiry, forAlice);
        vm.expectRevert(PolysiumPriceFeed.Deadline.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, uint64(block.timestamp + 2 days), tooLong);
    }

    function test_noTradePastCloseButDepositRevertsWhenStale() public {
        vault.fund(100e6);
        uint256 near = vault.createMarket(keccak256("soon"), uint64(block.timestamp + 120), 60, 7);
        _arm(near, 0, 5000, uint64(block.timestamp + 20));
        vault.buy(near, true, 2e6);
        vm.warp(block.timestamp + 60);
        uint64 closedAt = this.clock();
        _arm(near, 0, 5000, closedAt + 20);
        vm.expectRevert(PolysiumVault.Closed.selector);
        vault.buy(near, true, 1e6);
        vm.warp(block.timestamp + 50);
        vm.expectRevert(PolysiumVault.Stale.selector);
        vault.deposit(1e6);
    }

    function test_staleInventoryDoesNotFreezeWithdrawal() public {
        vault.fund(200e6);
        uint64 at = uint64(block.timestamp);
        vault.deposit(20e6);
        uint256 shares = vault.sharesOf(address(this));
        _arm(id, 0, 5000, at + 20);
        vault.buy(id, true, 4e6);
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
        bytes[] memory frozen = _sigs(id, 0, 5000, at + 20);
        vm.expectRevert(PolysiumPriceFeed.FrozenFeed.selector);
        feed.acceptQuote(address(vault), id, 0, 5000, at + 20, frozen);
        vault.split(id, 1e6);
        vm.warp(block.timestamp + 61);
        uint64 later = _now();
        _arm(id, 0, 5000, later + 20);
        vault.buy(id, true, 1e6);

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
        _arm(id, 0, 1, at + 20);
        vault.buy(id, true, 2e6);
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
        _arm(id, 0, 5000, at + 20);
        vault.buy(id, true, 2e6);
        assertEq(vault.teamFees(), 0);
        assertGt(vault.vaultFeesAccrued(), 0);
        vault.setRouteTeamToVault(false);
        at = uint64(block.timestamp);
        _arm(id, 0, 5000, at + 20);
        vault.buy(id, true, 1e6);
        assertGt(vault.teamFees(), 0);
        uint256 owed = vault.teamFees();
        vault.withdrawTeamFees(address(this));
        assertEq(vault.teamFees(), 0);
        assertEq(quote.balanceOf(address(this)) > 0, true);
        owed;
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
                try this.armAndBuy(id, 4500, at + 20) {
                    n++;
                } catch {}
            } else if (op == 3 && vault.yesOf(id, address(this)) >= 1e6) {
                try this.armAndSell(id, 4500, at + 20) {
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

    function clock() external view returns (uint64 t) {
        assembly {
            t := timestamp()
        }
    }

    function _now() internal view returns (uint64 t) {
        assembly {
            t := timestamp()
        }
    }

    function _solvent() internal view {
        assertEq(quote.balanceOf(address(vault)), vault.cash() + vault.locked() + vault.teamFees());
    }

    function armAndBuy(uint256 marketId, uint16 px, uint64 expiry) external {
        _arm(marketId, 0, px, expiry);
        vault.buy(marketId, true, 1e6);
    }

    function armAndSell(uint256 marketId, uint16 px, uint64 expiry) external {
        _arm(marketId, 0, px, expiry);
        vault.sell(marketId, true, 1e6);
    }

    function _signQuote(
        uint256 chainId,
        address vault_,
        uint256 marketId,
        uint8 outcome,
        uint16 px,
        uint64 expiry,
        address taker
    ) internal view returns (bytes[] memory sigs) {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                feed.DOMAIN(),
                keccak256(
                    abi.encode(
                        feed.QUOTE_TYPEHASH(),
                        chainId,
                        vault_,
                        marketId,
                        outcome,
                        px,
                        expiry,
                        taker,
                        feed.quoteNonce(),
                        feed.epoch()
                    )
                )
            )
        );
        sigs = _signDigest(digest);
    }

    function _arm(uint256 marketId, uint8 outcome, uint16 px, uint64 expiry) internal {
        feed.acceptQuote(address(vault), marketId, outcome, px, expiry, _sigs(marketId, outcome, px, expiry));
    }

    function _sigs(uint256 marketId, uint8 outcome, uint16 px, uint64 expiry) internal view returns (bytes[] memory sigs) {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                feed.DOMAIN(),
                keccak256(
                    abi.encode(
                        feed.QUOTE_TYPEHASH(),
                        block.chainid,
                        address(vault),
                        marketId,
                        outcome,
                        px,
                        expiry,
                        address(this),
                        feed.quoteNonce(),
                        feed.epoch()
                    )
                )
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
