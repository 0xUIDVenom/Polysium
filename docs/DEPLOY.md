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

The script deploys pUSD (6 decimals, `drip()` mints 1,000 pUSD per address per hour), the exchange, and a starter board. Each `createMarket` call passes an opening price for outcome 0 (`1e18` = 100%). The seed reserves are weighted to that price in the same transaction. Pass `0` to open uniform (`1/n`). Allowed prices are `0.01e18`–`0.99e18`, and every other outcome must also be at least `0.01`. The starter board uses 18% Yes on Bitcoin $150k, 22% on Ether $8k, 35% on HYPE $80, 40% on Brent $90, 25% on a Gulf landfall, 45% Hold on the Fed, 48% Democrats for the House, and 42% Harbor. Do not follow creation with a separate buy to move the price off 50%.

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
- `VITE_EXCHANGE_ADDRESS`
- `VITE_QUOTE_ADDRESS`
- `VITE_COLLATERAL_SYMBOL` (`pUSD` on testnet, `USDC` when mainnet collateral is confirmed)
- `VITE_ELYSIUM_RPC_URL` optional
- `VITE_WALLETCONNECT_PROJECT_ID` optional
- `VITE_AUTH_ENABLED=false`
