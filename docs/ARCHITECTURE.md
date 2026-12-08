# Architecture

Polysium lists fully collateralized outcome markets on Elysium.

Hyperliquid HIP-4 prices Yes and No on a merged order book inside HyperCore. That matcher is not available on an Arbitrum Orbit EVM. Polysium keeps the HIP-4 payoff model and prices shares with a constant-product pool:

- Locking 1 collateral unit mints one share of every outcome (a complete set).
- Spot price of outcome i is `(1 / reserve_i) / sum(1 / reserve_j)`. Prices sit in (0, 1) and sum to 1.
- A question pays 1 collateral on exactly one outcome. A scalar binary pays `f` and `1 - f`.
- Buys pay no fee. Sells and redeems pay `feeBps`, which defaults to 0 and is capped at 500. The owner can change it with `setMarketFee`.
- The owner can pause trading. Redeem stays open while paused.
- Caps: `globalCap` on total collateral, `marketCap` per market, `walletCap` per wallet per market. The testnet script sets 50,000 / 5,000 / 1,000.
- Only the owner creates markets. The resolver address (a wallet or a Safe) calls `settle` or `voidMarket`. Each market stores a resolution source URL.

There is no permissionless creation, no dispute module, and no market-making bot.

Perps, Pro, and Combos are interface placeholders. They do not send transactions.
