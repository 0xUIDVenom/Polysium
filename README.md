# Polysium

Outcome markets on Elysium. Fully collateralized. No leverage. Beta. No outside review is published.

The interface defaults to Elysium testnet (chain 99801). A labeled sample board is available when no exchange address is configured. Perps, Pro, and Combos are coming-soon pages and do not trade.

## Contracts

Foundry project in `contracts/`. HIP-4 style outcome tokens: prices in (0, 1) that sum to 1, complete-set collateral, admin resolver, pause, and size caps.

```bash
cd contracts
forge install foundry-rs/forge-std
forge test
```

Default caps in the testnet deploy script: 5,000 per market, 50,000 global, 1,000 per wallet per market. Fees default to 0. See `docs/DEPLOY.md`.

Do not import `elysiumTestnet` from `viem/chains`. That name is Vulcan Forged (chain 1338). Chain definitions live in `src/lib/chains.ts`.

## App

```bash
npm install
npm run dev    # http://localhost:8080
npm run build
npm run typecheck
```

Env vars: `.env.example`.

## Docs

Team notes are in `docs/team/`. Deploy steps are in `docs/DEPLOY.md`.
