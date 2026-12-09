# Swap HYPE to USDC and buy

The trade panel can swap native HYPE to USDC and buy an outcome in one transaction when the wallet has no USDC. Nothing in this change is deployed. The owner deploys `FeeReserve` and `SwapAndBuy` from `/admin/deploy` and signs both transactions. No private key is read or stored.

## Route

Elysium mainnet, chain 99901. Checked against `https://rpc.elysium.kinetiq.xyz` at block 20,633,501.

| Contract | Address | What was checked |
| --- | --- | --- |
| Universal Router | `0xA13f7611115752DEB2B13813BDDE16A5073e4b45` | 24,380 bytes of code. Runtime bytecode contains the PoolManager and Permit2 addresses. |
| PoolManager | `0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1` | 24,009 bytes. Emitted the pool's `Initialize` log. |
| V4Quoter | `0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5` | 6,118 bytes. `quoteExactInputSingle` selector `0xaa9d21cb` is in the code. |
| StateView | `0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE` | Bytecode contains the PoolManager. `getLiquidity` and `getSlot0` read the pool. |
| USDC | `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | `symbol()` USDC, `decimals()` 6. Same token the exchange quotes. |
| Exchange | `0x0888F39239835BC91EC82A70f74DD6DfF9A073fE` | Immutable in the helper. `quote()` is that USDC. |

Pool id `0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc`.

`Initialize` on the PoolManager, block 2,213,865: currency0 native HYPE (`address(0)`), currency1 USDC, fee 3000, tick spacing 60, hooks `address(0)`. StateView liquidity `243081162468809969`, lp fee 3000. `quoteExactInputSingle` of 1 HYPE returned 58.854157 USDC. `quoteExactOutputSingle` of 10 USDC returned 0.169907087194396687 HYPE.

A Foundry fork of that RPC deploys the helper, quotes the live quoter, swaps through the live router, and buys market 0 on the live exchange. The test is `testFork_quoterAndSwapBuysOnTheLivePool`. CI runs the unit tests and skips the fork so a public RPC blip cannot fail the build.

Other pools were read and not used:

- USDC/WHYPE v4 pool `0x7bc032d75b742560db1a08dad3599623e39beae42856b592e132c0b498a62752` is in the same PoolManager (dynamic fee, hook `0xBA9D1F542E82289aA658049Aaa8C575340D43DE3`). One WHYPE quoted 59.060153 USDC. The hook is a proxy, so the hookless native pool is the one the helper calls.
- The 1% native pool `0x7766bc8f2fd542e52b6cbeac406cf0f49e353aa38963ccaf0adc1e9fbeaa62e5` also quotes, and is much thinner (0.01 HYPE returned 0.546543 USDC).
- Aero pool `0x97796D80b6A1db78632f7451196b04f307329EB6` is a 45-byte proxy to `0x1642634C8CB1C9f1B84c9a1a08534F8c3F4E89f8`. token0 USDC, token1 WHYPE, factory `0xEfd7A089D3057F05189B05f74Ffcf30610c42891`, liquidity `1454863888431528642`. No router or quoter was found on the factory.
- Ramses pool `0xD329b88BA62483918c3F6c9421178345cF9EEBc2` is USDC/WHYPE, factory `0x29cd8852FF040CfE74fb20277A121eD1293AFb41`, liquidity `279216453642572547`, fee 650, tick spacing 50. No quoter was found on the factory.

## What one transaction does

1. The user sends native HYPE with a deadline and `minUsdcOut`.
2. The helper calls the Universal Router: exact-input single-hop swap, settle native HYPE, take USDC. The router enforces `minUsdcOut` and the deadline. `minHopPriceX36` is 0.
3. The helper checks the USDC balance again. The fee is `usdcOut * feeBps / 10_000`, default 30 bips, and the contract rejects any setting above 100 bips. The whole fee is transferred to `feeReserve`. None of it is sent to the owner or the trader.
4. The helper buys the chosen outcome for an exact USDC `investment` and transfers the new shares to the user. The exchange is immutable and has no buy-for, so it mints to the helper first.
5. USDC left after the fee and the buy, and any HYPE the router returns, go back to the user. HYPE that was already on the helper stays there.

`FeeReserve.forward` moves its whole USDC balance only to a contract. An EOA is rejected. The owner of `SwapAndBuy` cannot set the reserve to their own address, to this contract, to the exchange, or to the router.

## SECURITY

- **Slippage.** The router reverts when the pool pays less than `minUsdcOut`. The helper reverts again if the USDC balance grew by less than that, or if what remains after the fee is below `investment`. The exchange reverts if the shares are below `minShares`. A missed quote returns the HYPE because the whole transaction reverts.
- **Fee cap.** `setFeeBps` reverts above 100. Tests cover 101 bips reverting, 100 bips taking exactly 1%, and the default 30 bips taking exactly 0.3%. The reserve balance increases by the fee and the owner's USDC balance does not.
- **Reentrancy.** `swapAndBuy` holds a lock across the router call, the fee transfer, the buy, the share transfer, and both refunds. A router that calls `swapAndBuy` again reverts. `receive` has no logic. USDC approval for the exchange is set to the investment after the swap and cleared after the buy. The router is never approved to spend USDC.
- **Leftovers.** Tests send extra HYPE and extra USDC. The user receives the unused USDC and the unused HYPE. The helper's USDC balance and HYPE balance are 0 afterwards. The shares sit on the user, not on the helper.
- **Wallet cap.** `buy` attributes `walletCost` to `msg.sender`. That is the helper, for every trader. On the live exchange `walletCap` is 10 USDC per market. Swap-and-buy stops with `CapExceeded` once the helper has spent that much on a market. The owner has to raise `walletCap` before this path can carry real size. The global cap and each market cap still apply.
- **Reserve.** Fees cannot be withdrawn to a person's wallet by this contract. A later owner can point `feeReserve` at a different contract. That owner is trusted to point it at Rounds or the liquidity pool, not at a personal smart wallet.
- **Admin page.** The deploy buttons send the creation bytecode of `FeeReserve` and `SwapAndBuy` through the connected Rabby wallet. The constructor args are the live USDC, the connected owner, the exchange, the router above, and the reserve the owner just deployed.

## Tests

`contracts/test/SwapAndBuy.t.sol` covers slippage, the fee cap, the reserve forward, router reentrancy, leftover HYPE and USDC, an expired deadline, the helper wallet cap, and the pool id. `src/lib/swap-route.test.ts` covers the gross-up so the fee still leaves the typed investment.
