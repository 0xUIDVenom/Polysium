# HypeSwap

HypeSwap turns native HYPE into USDC and stops there. The trader then buys the outcome from their own wallet. Nothing in this change is deployed. The owner deploys `FeeReserve` and `HypeSwap` from `/admin/deploy` and signs both. No private key is read or stored. The owner address passed to both constructors is intended to be Cash's Safe.

## Route

Elysium mainnet, chain 99901. Checked against `https://rpc.elysium.kinetiq.xyz` at block 20,633,501.

| Contract | Address | What was checked |
| --- | --- | --- |
| Universal Router | `0xA13f7611115752DEB2B13813BDDE16A5073e4b45` | 24,380 bytes of code. Runtime bytecode contains the PoolManager and Permit2 addresses. |
| PoolManager | `0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1` | 24,009 bytes. Emitted the pool's `Initialize` log. |
| V4Quoter | `0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5` | 6,118 bytes. `quoteExactInputSingle` selector `0xaa9d21cb` is in the code. |
| StateView | `0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE` | Bytecode contains the PoolManager. `getLiquidity` and `getSlot0` read the pool. |
| USDC | `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | `symbol()` USDC, `decimals()` 6. |
| Exchange | `0x0888F39239835BC91EC82A70f74DD6DfF9A073fE` | Not called by HypeSwap. The trader calls `buy` on it. |

Pool id `0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc`.

`Initialize` on the PoolManager, block 2,213,865: currency0 native HYPE (`address(0)`), currency1 USDC, fee 3000, tick spacing 60, hooks `address(0)`. StateView liquidity `243081162468809969`, lp fee 3000. `quoteExactInputSingle` of 1 HYPE returned 58.854157 USDC. The active depth on this pool is about $25–30k, so the trade panel shows price impact and warns above 1%.

A Foundry fork quotes the live quoter, swaps through the live router, and then the test wallet approves and buys market 0 itself. `walletCost` for that buy is on the wallet, and HypeSwap's `walletCost` stays 0. CI runs `forge test --no-match-test testFork`.

## What the swap does

1. The user sends native HYPE with a deadline and `minUsdcOut`.
2. HypeSwap calls the Universal Router: exact-input single-hop swap, settle native HYPE, take USDC. The router enforces `minUsdcOut` and the deadline.
3. HypeSwap checks the USDC balance again. The fee is `usdcOut * feeBps / 10_000`, default 30 bips. `MAX_FEE_BPS` is an immutable 100, set in the constructor. The whole fee is transferred to `feeReserve`.
4. The remaining USDC is transferred to `msg.sender`. Leftover HYPE is refunded to the same address. HYPE that was already on the contract stays there.
5. The trade panel's second step approves the exchange if needed and calls `buy` from that same wallet.

`FeeReserve` does not pay out immediately. The owner calls `proposeForward` with a recipient that already has code, waits `CHANGE_DELAY` (2 days), then `applyForward` sends the entire USDC balance to that address. Code at apply time rejects an empty address. It does not stop a contract wallet, or a contract that later sends the tokens to a person.

## SECURITY

- **M-01, wallet cap.** HypeSwap does not call the exchange. Each buy is `msg.sender` on the exchange, so the live $10 `walletCap` applies per trader. The cap is not raised. A test swaps for two traders and has each buy 2 USDC under a 3 USDC cap. HypeSwap's `walletCost` stays 0.
- **L-01, fee changes.** `MAX_FEE_BPS` is immutable and is 100. `proposeFeeBps` / `applyFeeBps` and `proposeFeeReserve` / `applyFeeReserve` are the only ways to change the fee or the reserve. `apply` reverts until `CHANGE_DELAY` (2 days) has passed. The owner can cancel a proposal. Ownership is OpenZeppelin `Ownable2Step`: `transferOwnership` only sets a pending owner, and that account must call `acceptOwnership`. `renounceOwnership` reverts on `HypeSwap` and on `FeeReserve`. The constructor's `initialOwner` is intended to be Cash's Safe, so the Safe is the owner from the first block.
- **R-L1, fee payout.** `proposeForward` / `applyForward` are the only way out of `FeeReserve`. Apply waits the same 2 days. The recipient must have code at propose time and again at apply time, so an empty address is rejected. That check is not a ban on personal wallets: the recipient can be a contract wallet, or a contract that pays someone later.
- **R-L2, renounce.** Both contracts override `renounceOwnership` and revert. A test calls it on each and checks that `owner()` is unchanged.
- **L-02, HYPE slippage.** The swap buffer defaults to 0.5%. The trader can change it. Above 2% the panel warns. The share buy keeps its own slippage control.
- **Price impact.** The panel compares a 0.001 HYPE spot quote with the trade quote and shows the impact. Above 1% it warns that the pool is about $25–30k deep.
- **Slippage on the swap.** The router reverts below `minUsdcOut`. HypeSwap reverts again if the USDC balance grew by less than that. A missed quote returns the HYPE because the transaction reverts.
- **Reentrancy.** `swap` holds a lock across the router call, the fee transfer, the USDC payout, and the HYPE refund. A router that calls `swap` again reverts. `receive` has no logic. The router is never approved to spend USDC.
- **Reserve.** When the reserve address is set, it must have code, and it cannot be the owner, this contract, or the router. Code at that moment rejects an empty address. The Safe chooses the later reserve. Moving USDC out of `FeeReserve` waits 2 days.
- **Admin page.** The deploy buttons send the creation bytecode through the connected Rabby wallet. The owner argument is the Safe address typed on the page, not the signing wallet.

## Tests

`contracts/test/HypeSwap.t.sol` covers slippage, the fee timelock and the 1% cap, reserve changes, the 2-day forward, `renounceOwnership` reverting, Ownable2Step, router reentrancy, leftover HYPE, the USDC payout, an expired deadline, two traders buying under their own wallet caps, and the pool id. `src/lib/swap-route.test.ts` covers the gross-up, the 0.5% default, the 2% warning, and the 1% impact warning.
