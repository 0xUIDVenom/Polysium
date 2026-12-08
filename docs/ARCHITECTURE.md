# Architecture

Polysium lists fully collateralized outcome markets on Elysium.

Hyperliquid HIP-4 prices Yes and No on a merged order book inside HyperCore. That matcher is not available on an Arbitrum Orbit EVM. Polysium keeps the HIP-4 payoff model and prices shares with a constant-product pool:

- Locking 1 collateral unit mints one share of every outcome (a complete set).
- Spot price of outcome i is `(1 / reserve_i) / sum(1 / reserve_j)`. Prices sit in (0, 1) and sum to 1.
- `createMarket` takes `openingPriceWad` for outcome 0 (0 means uniform). Reserves are weighted to that price in the creation transaction, and the creator is minted the inventory that keeps every outcome fully collateralized. The book is never live at a flat 50% while a later trade sets the real price.
- A question pays 1 collateral on exactly one outcome. A scalar binary pays `f` and `1 - f`.
- Fees are locked at 0 for this launch (`MAX_FEE_BPS = 0`). When a fee is non-zero, it is credited to `feesOwed` and withdrawn with `claimFees`. Sell and redeem never transfer to the fee recipient, so a blocklisted recipient cannot freeze an exit. Void redeems never charge a fee. A void pays `1/N` per share (0.5 on a binary), not the cost of the position.
- The quote token must report `decimals() == 6`.
- Buy and split stop while paused and at `endTime`. Sell stops at `endTime` but still works while paused. Merge and redeem stay open through pause and after `endTime`. There is no `removeLiquidity`; the seed LP redeems after settle or void.
- `closeMarket` (owner) sets `endTime` to now. `voidMarket` is resolver-only. Before `endTime` it is allowed only when nobody but the seed holds shares.
- Caps: `globalCap` on total collateral, `marketCap` per market, `walletCap` per wallet per market. The testnet script sets 50,000 / 5,000 / 1,000.
- Only the owner creates markets. The resolver address (a wallet or a Safe) calls `settle` or `voidMarket`. Each market stores a resolution source URL.

There is no permissionless creation, no dispute module, and no market-making bot.

Perps, Pro, and Combos are interface placeholders. They do not send transactions.
