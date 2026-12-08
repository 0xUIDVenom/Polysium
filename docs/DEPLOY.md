# Deploy

## Testnet (chain 99801)

The deployer key is an env var. Never commit it.

```bash
cd contracts
forge install foundry-rs/forge-std   # once
export PRIVATE_KEY=0x...             # throwaway key with test HYPE
export RESOLVER=0x...                # optional; defaults to the deployer. Point this at a Safe when you have one.
forge script script/Deploy.s.sol:Deploy \
  --rpc-url https://testnet-rpc.elysium.kinetiq.xyz \
  --broadcast
```

The script deploys pUSD (6 decimals, `drip()` mints 1,000 pUSD per address per hour), the exchange, and a starter board.

Caps set by the script:

- global TVL: 50,000 pUSD
- per market: 5,000 pUSD
- per wallet per market: 1,000 pUSD
- fees: 0

After deploy, put the logged addresses in `VITE_EXCHANGE_ADDRESS` and `VITE_QUOTE_ADDRESS`.

Test collateral for QA wallet `0x4B25DCb1feab233e4fc89896739b5F177A2BbdF2` is minted in the same script (1,000 pUSD). Test HYPE for gas is a separate transfer from the deployer:

```bash
cast send 0x4B25DCb1feab233e4fc89896739b5F177A2BbdF2 --value 1ether \
  --rpc-url https://testnet-rpc.elysium.kinetiq.xyz \
  --private-key "$PRIVATE_KEY"
```

Who resolves a testnet market: the `RESOLVER` address (the deployer, unless you set `RESOLVER`). That address calls `settle(id, winner)` after `endTime`, or `voidMarket(id)`. The owner key can `setResolver` to a Safe later. The resolution source URL is stored per market and shown on the market page.

Faucet for gas: https://testnet.elysium.kinetiq.xyz/faucet (requires a small real balance on the claiming wallet). pUSD does not need that faucet; call `drip()` on the quote token.

## Mainnet (chain 99901) — owner only

Do not run this from CI. Collateral is not hardcoded. USDC on Elysium is the candidate; confirm the address before broadcasting.

```bash
export PRIVATE_KEY=0x...
export CONFIRM_MAINNET=polysium-mainnet-99901
export QUOTE_TOKEN=0x...          # confirmed 6-decimal stable
export FEE_RECIPIENT=0x...
export RESOLVER=0x...             # Safe
export GLOBAL_CAP=50000000000     # 50,000 tokens at 6 decimals
forge script script/DeployMainnet.s.sol:DeployMainnet \
  --rpc-url https://rpc.elysium.kinetiq.xyz \
  --broadcast
```

Then set per-market caps (5,000) and the wallet cap (1,000) with `setMarketCap` / `setWalletCap`, and create markets with fee `0`.

## Vercel

Root build: `npm run build`. Required env:

- `VITE_CHAIN=testnet` (flip to `mainnet` when the owner has deployed)
- `VITE_EXCHANGE_ADDRESS`
- `VITE_QUOTE_ADDRESS`
- `VITE_COLLATERAL_SYMBOL` (`pUSD` on testnet, `USDC` when mainnet collateral is confirmed)
- `VITE_ELYSIUM_RPC_URL` optional
- `VITE_WALLETCONNECT_PROJECT_ID` optional
- `VITE_AUTH_ENABLED=false`
