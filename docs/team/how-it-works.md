# How Polysium works

**Beta.** Polysium is new software. No outside review of its contracts is published. Position caps and a pause switch are in place.

## What Polysium is
Polysium is a prediction market on Elysium. You trade shares in the outcome of a question. Each share pays 1 collateral unit if the outcome happens and 0 if it does not.

Elysium is an Arbitrum Orbit Layer 2 that settles to HyperEVM and uses HYPE for gas. Polysium mirrors the design of Hyperliquid's HIP-4 outcome markets. Polysium is independent of Hyperliquid and Kinetiq.

Pricing is a constant-product pool over complete sets, because an EVM does not have HyperCore's matcher. Prices stay in (0, 1) and sum to 1. Opening is free. Selling and redeeming pay the market fee, which defaults to 0.

## 1. Pick a market
Each market has a question, rules, a public resolution source URL, an end time, and a resolver address. Only the admin creates markets.

## 2. Buy or sell shares
Buy spends collateral and receives outcome shares. Sell returns collateral minus the fee. Split locks 1 collateral for one share of every outcome. Merge returns that collateral before resolution.

## 3. The market resolves
After the end time, the resolver sets the winning outcome, or a scalar fraction on a binary market. There is no dispute module.

## 4. Claim
`redeem` pays winning shares from the locked collateral. A void pays each share an equal slice of the remaining collateral.

## Caps
5,000 per market, 50,000 global, 1,000 per wallet per market, in collateral units. Configurable by the owner.

## What you need
1. An EVM wallet.
2. Elysium testnet: chain ID 99801, RPC https://testnet-rpc.elysium.kinetiq.xyz, currency HYPE. Do not use viem's built-in `elysiumTestnet` (that is chain 1338).
3. HYPE for gas.
4. The collateral token configured for that network. Testnet is the deployed pUSD. Mainnet stable is not decided; the candidate is USDC and the address stays an env var.
