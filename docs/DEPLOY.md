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

The script deploys pUSD (6 decimals, `drip()` mints 1,000 pUSD per address per hour), the exchange, and the curator's binary catalog. Each market's `endTime` is that market's `close_utc`, not a shared 90-day window. The opening Yes price is the catalog `starting_price_yes`, applied inside `createMarket`. A market whose close is already in the past is skipped. On chain 99801 only, the script also creates one QA market that closes 45 minutes after the deploy so resolve and redeem can be tested. Placeholder boards (Harbor, a flat 90-day end, multi-outcome questions) are not seeded.

Caps set by the script:

- global open-interest cap: 50,000 pUSD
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

The owner signs with a ledger or a keystore. The script does not read a private key.

```bash
export CONFIRM_MAINNET=polysium-mainnet-99901
export QUOTE_TOKEN=0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65   # candidate USDC, confirm first
export FEE_RECIPIENT=0x...
export RESOLVER=0x...             # Safe. Pass this same address as resolver on createMarket.
export GLOBAL_CAP=50000000000     # optional, default 50,000. Hard max 100,000.
export WALLET_CAP=1000000000      # optional, default 1,000 per wallet per market.
forge script script/DeployMainnet.s.sol:DeployMainnet \
  --rpc-url https://rpc.elysium.kinetiq.xyz \
  --ledger --broadcast
```

Runbook: the signer deploys and sets caps, then creates markets with `resolver = RESOLVER` and an `openingPriceWad` for outcome 0 (`0` opens uniform). If `RESOLVER` is not the signer, the script calls `transferOwnership(RESOLVER)`. The Safe must call `acceptOwnership` before it can pause, change caps, or create markets. Fees are locked at 0 (`MAX_FEE_BPS = 0`). Per-market cap on each `createMarket` is 5,000 collateral units. The opening price is applied inside `createMarket`; there is no second transaction.

## Vercel

Root build: `npm run build`. Required env:

- `VITE_CHAIN=testnet` (flip to `mainnet` when the owner has deployed)
- `VITE_DEMO=true` shows the 15-market launch board and a 1,000 pUSD simulated balance when no exchange address is set. A mainnet build ignores it.
- `VITE_EXCHANGE_ADDRESS`
- `VITE_QUOTE_ADDRESS`
- `VITE_COLLATERAL_SYMBOL` (`pUSD` on testnet, `USDC` when mainnet collateral is confirmed)
- `VITE_ELYSIUM_RPC_URL` optional
- `VITE_WALLETCONNECT_PROJECT_ID` optional
- `VITE_AUTH_ENABLED=false`
- `VITE_DEPLOY_BLOCK` — the `deployBlock` field in `deployments/<chainId>.json`. The deploy script writes that file, including `deployBlock`, next to the repo root. Log reads start at `max(deployBlock, latest - 2000)` and walk forward in 2000-block chunks.
- HYPE, kHYPE, Kinetiq, and Elysium marks are shown on market cards from files in `public/icons/assets/`. `VITE_CHAIN=mainnet` points reads and writes at chain 99901 and uses `VITE_ELYSIUM_RPC_URL` for that chain.
