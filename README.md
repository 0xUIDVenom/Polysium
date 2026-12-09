<p align="center">
  <img src="public/icon-192.png" alt="Polysium" width="96" />
</p>

<h1 align="center">Polysium</h1>

<p align="center">
  Onchain prediction markets on Elysium.<br />
  Binary Yes/No shares, priced by an AMM and settled in USDC.
</p>

<p align="center">
  <a href="https://github.com/0xUIDVenom/Polysium/actions/workflows/ci.yml"><img src="https://github.com/0xUIDVenom/Polysium/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Elysium-99901-7F92FC" alt="Elysium mainnet, chain 99901" />
  <img src="https://img.shields.io/badge/quote-USDC-3DDC97" alt="Quote token USDC" />
  <a href="https://polysium.app"><img src="https://img.shields.io/badge/site-polysium.app-111111" alt="polysium.app" /></a>
</p>

<p align="center">
  <a href="https://polysium.app">Live app</a>
  ·
  <a href="https://x.com/0x_Polysium">X</a>
  ·
  <a href="https://elysium.kinetiq.xyz/explorer/address/0x0888f39239835bc91ec82a70f74dd6dff9a073fe">Verified exchange</a>
  ·
  <a href="https://github.com/0xUIDVenom/Polysium/pull/1">PR #1</a>
</p>

## What Polysium is

Polysium lists fully collateralized outcome markets on [Elysium](https://elysium.kinetiq.xyz) mainnet, chain id **99901**. Elysium is a Kinetiq L2. It settles to HyperEVM, and gas is HYPE.

A winning share redeems 1 quote token, and a losing share redeems 0. HIP-4 mirroring coming. HyperCore's matcher is not available on this EVM, so price comes from a constant-product pool over complete sets. Polysium is independent of Hyperliquid and of Kinetiq.

This launch is the exchange. Positions are fully collateralized in USDC locked on the contract. There is no leverage and no liquidation. Trading fee on this deployment is 0 (`MAX_FEE_BPS = 0`), and the contract has no fee setter.

The app is a React 19 site on TanStack Start, Vite, and Tailwind, with wagmi and viem for the chain. Wallets connect through an injected provider. Privy loads only when `VITE_PRIVY_APP_ID` is set. The first visit asks the reader to confirm they are 18 or older.

Chain definitions live in `src/lib/chains.ts`. Do not import `elysiumTestnet` from `viem/chains`. That name is Vulcan Forged (chain 1338).

## Live markets

Both markets read a Coinbase HYPE-USD 1-minute candle. YES if the candle that opens at 16:00:00 UTC is at or above the strike. A tie is YES. Source: `https://www.coinbase.com/advanced-trade/spot/HYPE-USD`.

| Id | Question | Closes |
| --- | --- | --- |
| 0 `hype-ge-60-dec22` | Will HYPE be at or above $60 at 16:00 UTC on Dec 22, 2026? | 16:00 UTC, Dec 22, 2026 |
| 1 `hype-ge-58-dec31` | Will HYPE be at or above $58 at 16:00 UTC on Dec 31, 2026? | 16:00 UTC, Dec 31, 2026 |

The record is `deployments/99901.json` (also copied to `public/deployments/99901.json`, which the app reads). Deploy block **20517842**.

## How a market works

One USDC locks one Yes share and one No share. That pair is a complete set. Spot price of outcome *i* is `(1 / reserve_i) / Σ(1 / reserve_j)`. Prices sit in (0, 1) and sum to 1. The owner sets the opening Yes price inside `createMarket`, so the book does not print a flat 50% and wait for a later trade to correct it.

| Step | What happens |
| --- | --- |
| **Buy** | Spend USDC, receive Yes or No shares. Smallest buy or split is 1 USDC. A buy that would push any outcome outside 1¢–99¢ reverts. |
| **Sell** | Return shares to the pool and receive USDC. Allowed while the market is paused. Blocked once `endTime` has passed, and blocked when the trade would leave the 1¢–99¢ band. |
| **Split / merge** | Split locks USDC and mints one share of every outcome. Merge returns a complete set for the same amount of USDC, with no fee. Merge stays open through pause and after `endTime`. |
| **Price** | Read `priceWad(id, outcome)`. A price of 0.27 is the pool's mark that the outcome pays about 27% of a full USDC. |
| **Close** | `closeMarket` sets `endTime` to now. The owner or that market's resolver can call it. It stops trading. It does not pick a winner. |
| **Settle** | After `endTime`, the resolver calls `settle(id, winner)`. On these binaries the winner index is `0` (Yes) or `1` (No). A scalar market uses `settleScalar` and pays `f` and `1 - f`. |
| **Redeem** | `redeem` pays the winning shares from the collateral locked in the exchange. A losing share pays 0. A void pays `1/N` per share (0.5 on a binary) and charges no fee. |

Buys and splits stop while the exchange is paused and at `endTime`. Sells stop at `endTime` and still work while paused, inside the price band. Merge and redeem stay open through pause and after the close. There is no `removeLiquidity`. The seed inventory redeems after settle or void.

Only the owner creates markets. There is no permissionless creation and no dispute module. Each market stores a public resolution URL.

## Contracts

Solidity 0.8.26, Foundry, optimizer on, `via_ir`. The quote token must report `decimals() == 6`.

| Contract | Address | Role |
| --- | --- | --- |
| `PolysiumExchange` | [`0x0888f39239835bc91ec82a70f74dd6dff9a073fe`](https://elysium.kinetiq.xyz/explorer/address/0x0888f39239835bc91ec82a70f74dd6dff9a073fe) | AMM, collateral, and settlement. Source verified on the explorer. |
| USDC | [`0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`](https://elysium.kinetiq.xyz/explorer/address/0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65) | Quote token. 6 decimals. |
| `FeeReserve` | [`0xbcff4d9be972a92fa500a2aebab0abad616d2fe8`](https://elysium.kinetiq.xyz/explorer/address/0xbcff4d9be972a92fa500a2aebab0abad616d2fe8) | Holds the HypeSwap fee. |
| `HypeSwap` | [`0x0c0062b62cf2a7789c76f5a8f70788a80476fb94`](https://elysium.kinetiq.xyz/explorer/address/0x0c0062b62cf2a7789c76f5a8f70788a80476fb94) | In-app HYPE to USDC swap. |
| Owner, resolver, fee recipient | [`0x4b29ccfbe2e4c48861aafba97a6ce8d77b9328fd`](https://elysium.kinetiq.xyz/explorer/address/0x4b29ccfbe2e4c48861aafba97a6ce8d77b9328fd) | Same address in `deployments/99901.json`. Currently an EOA. A Safe is recommended and has to accept ownership. |

`QuoteToken` (`pUSD`) is the testnet faucet token. Mainnet does not use it. `MulDiv` is the 512-bit multiply-divide used for prices and payouts.

Caps are owner-set: a global ceiling, a per-market ceiling, and a per-wallet ceiling (zero turns the wallet cap off). The contract rejects a seed under 40 USDC. Live cap values are whatever was signed at deploy. They are not stored in `deployments/99901.json`. The testnet script's defaults are 5,000 per market, 50,000 global, and 1,000 per wallet, in quote units. Each figure is a ceiling on new deposits.

RPC: `https://rpc.elysium.kinetiq.xyz`. Testnet is chain **99801**, RPC `https://testnet-rpc.elysium.kinetiq.xyz`.

## Architecture

```mermaid
flowchart TB
  trader["Trader wallet"]
  app["polysium.app"]
  exchange["PolysiumExchange"]
  usdc["USDC"]
  owner["Owner"]
  resolver["Resolver"]
  elysium["Elysium 99901"]
  hyperevm["HyperEVM"]

  app -->|"read markets, send transactions"| exchange
  trader -->|"buy, sell, split, merge, redeem"| exchange
  exchange -->|"lock and pay quote"| usdc
  owner -->|"create, pause, caps"| exchange
  resolver -->|"settle, void, close"| exchange
  exchange --- elysium
  elysium -->|"settles on"| hyperevm
```

The browser talks to the exchange directly. `services/signer/` is a HIP-4 quote signer for a price feed that this launch does not use. It broadcasts nothing. Its key files are gitignored.

## Repository

```text
contracts/          Foundry project: PolysiumExchange, QuoteToken, MulDiv, deploy scripts, tests
src/                TanStack Start app (routes, wagmi, catalog, admin deploy)
src/routes/         Home, market, portfolio, docs, terms, and /admin/deploy
public/             Brand, icons, and public/deployments/99901.json
deployments/        Mainnet record and the market lists (99901 and 99801)
scripts/            npm run dev wrapper, demo-bundle check, deploy-mainnet.sh
services/signer/    Unused quote signer. No keys in git.
docs/               Deploy runbooks and team notes
.github/workflows/  CI: production build with the demo catalog stripped
```

Perps, Pro, and Combos are labeled coming soon. They do not send transactions.

## Local development and tests

Node 22. Copy `.env.example` to a gitignored `.env` if you need overrides. Never commit `.env`.

```bash
npm install
npm run dev          # http://localhost:8080
npm run typecheck
npm test
npm run build        # production build also runs the database migrate script
```

`VITE_CHAIN` defaults to `testnet`. A mainnet build reads `public/deployments/99901.json` when the address overrides are empty. `VITE_DEMO` is ignored when `VITE_CHAIN=mainnet`.

| Variable | Purpose |
| --- | --- |
| `VITE_CHAIN` | `testnet` (99801) or `mainnet` (99901). |
| `VITE_MAINNET_BETA` | Banner stays up unless this is `false`. |
| `VITE_DEMO` | Simulated board. Leave `false` for any production build. |
| `VITE_ELYSIUM_RPC_URL` | Optional RPC. The public RPC is the fallback. |
| `VITE_EXCHANGE_ADDRESS` | Overrides the JSON exchange. Empty on mainnet uses the file. |
| `VITE_QUOTE_ADDRESS` | Overrides the JSON quote token. |
| `VITE_COLLATERAL_SYMBOL` | Display symbol. Mainnet code uses USDC. |
| `VITE_DEPLOY_BLOCK` | Optional log cursor. Otherwise the JSON `deployBlock`. |
| `VITE_PRIVY_APP_ID` | Empty keeps Privy off. Injected wallets still work. |
| `VITE_WALLETCONNECT_PROJECT_ID` | Optional. Empty keeps WalletConnect off. |
| `VITE_AUTH_ENABLED` | Stays `false` for this beta. |
| `VITE_USE_PARTNER_LOGOS` | Official HYPE and Kinetiq marks. Off until permission is confirmed. |
| `ZEROX_API_KEY` | Server-only 0x key for `/api/zerox`. Not a `VITE_` variable, so it never ships in the client bundle. Leave it empty in git. |

Foundry tests need `forge-std` (it is gitignored under `contracts/lib`):

```bash
cd contracts
forge install foundry-rs/forge-std
forge test
```

`npm test` runs the Node tests under `scripts/` and `src/lib/` (catalog, age gate, social score, auth helpers, and the 0x proxy). CI (`.github/workflows/ci.yml`) runs `npm ci`, then `VITE_DEMO=false VITE_CHAIN=mainnet npm run build`, then `node scripts/check-demo-bundle.mjs`.

## Deposit

Deposit swaps a token the wallet already holds into Elysium USDC (`0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`). Same-chain swaps on Elysium use the 0x Swap API (`/swap/allowance-holder/price` and `/swap/allowance-holder/quote`). Other chains use the Cross-Chain API (`/cross-chain/quotes` and `/cross-chain/status`). The browser calls `/api/zerox`. That route reads `ZEROX_API_KEY`, sends `0x-api-key` and `0x-version: v2`, and does not return the key. If 0x has no route, the panel says "Route not available". Approval is the quoted sell amount to `issues.allowance.spender` (or `allowanceTarget` when that is the spender the quote names). It is not an unlimited allowance.

`npm test` includes the proxy validation tests in `src/lib/zerox-proxy.test.ts`.

## Deployment

The live exchange was signed from `/admin/deploy`. That route is not in the nav. The owner connects an injected wallet on chain 99901 and signs each step: deploy `PolysiumExchange`, set the global cap and the wallet cap, approve USDC, create the two HYPE markets, then read back `owner()`, `pendingOwner()`, the fee recipient, and each market. The page prints the JSON to commit into `deployments/99901.json` and `public/deployments/99901.json`. It does not read a private key from the repo.

`scripts/deploy-mainnet.sh` is the Foundry path for a later run. It exits if `PRIVATE_KEY` is set. A real broadcast is `ledger` or `interactive` only. On chain 99901 the script also requires `OWNER`, `RESOLVER`, `SEED`, `MARKET_CAP`, `WALLET_CAP`, and `GLOBAL_CAP`. It does not fall back to the signer, and it does not create every row in the catalog. Set `MARKETS=id1,id2` or `TIER=0`. Five-minute rows stay out unless `INCLUDE_UPDOWN=true`.

```bash
unset PRIVATE_KEY
bash scripts/deploy-mainnet.sh dry-run
bash scripts/deploy-mainnet.sh ledger
```

Details: `docs/DEPLOY-MAINNET.md` and `docs/DEPLOY.md`. No key, seed phrase, or signer secret belongs in this repository. `services/signer/secrets/` is gitignored.

## Security

[PR #1](https://github.com/0xUIDVenom/Polysium/pull/1) passed an internal security review; fixes N-06 to N-09 are listed below. There was no external review beyond that. The changes are in `contracts/src/PolysiumExchange.sol` and covered by the Foundry review tests.

Fixes from that internal security review:

- **N-06.** Selling an entire outcome position does not brick `priceWad` or `outcomeBoard` (`test_PoC_fullLiquidityRemoval`). An open market has no `removeLiquidity`. The seed inventory redeems after settle or void.
- **N-07.** `voidMarket` on an unknown id reverts with `BadStatus`, so it cannot consume market id 0 (`test_PoC_voidNonexistentBricksFutureMarket`).
- **N-08.** A pause blocks new buys and splits. Merge still succeeds, so a pause does not trap a complete set (`test_PoC_pauseBlocksExit`). Sells and redeems stay open as well.
- **N-09.** A void pays `1/N` per share and charges no fee (`test_PoC_feeOnVoid`).

The same review also closed **H-01**. A buy or split at or after `endTime` reverts with `Closed`, so a late trade cannot buy the seed. `closeMarket` lets the owner or the resolver set `endTime` to now. `settle` still reverts with `TooEarly` before that. On a future redeploy, a non-zero fee is credited to `feesOwed` and withdrawn with `claimFees`. Sell and redeem do not push tokens to the fee recipient. This deployment rejects any fee above 0.

Still pending an internal security review, and not part of the live exchange:

- **Vault.** Not deployed. The in-app line says vault fees come later. Trades settle against the exchange's own USDC balance.
- **Fee sink.** Not deployed. The fee recipient is an address on the exchange, and the fee is 0.
- **New rounds.** Five-minute Up/Down markets are not on mainnet. They were outside the PR #1 review.

Other risks:

- A trade that would move any outcome outside **1¢–99¢** reverts. A share sitting on that floor cannot be sold. Holders redeem after settle.
- The resolver chooses the winner. There is no dispute module. A wrong or compromised resolver can set a bad result. `voidMarket` is the path when the rules say the market cannot be resolved.
- The owner can pause new buys and splits, change caps, and move the resolver. Caps limit size. They do not remove loss inside the cap.
- Liquidity can be thin. A share can pay 0. Elysium or the quote token can fail. You can lose the USDC you deposit.
- The seed inventory is the owner's opening position. There is no separate market-making bot.

## Roadmap

- **Five-minute rounds.** Up/Down windows are in `deployments/markets-99901.json` with `updown: true`. Creating them requires `INCLUDE_UPDOWN=true` on a later deploy, after their own internal security review. They are not on mainnet.
- **In-app swap.** HypeSwap and its fee reserve are deployed. A trader can swap HYPE to USDC, then buy from their own wallet.
- **Vault.** Only after that contract passes an internal security review. The exchange does not route trades through one today.
- **Parlays.** The Combos page is a coming-soon placeholder. A parlay would pay only if every leg is correct. It does not trade.

## Disclaimer

Polysium is beta software. Outcome shares can expire worthless. You can lose the full amount you spend, plus gas. Nothing in this repository is investment, legal, or tax advice. Markets are created and resolved by an admin address. Transactions on Elysium cannot be reversed from the app.

Use [polysium.app](https://polysium.app) and the addresses in this file. Polysium will not ask for a seed phrase. The only official X account is [@0x_Polysium](https://x.com/0x_Polysium).

The in-app terms are a working draft in `docs/team/terms.md`. They are not a counsel-reviewed agreement.

## License

This repository has no `LICENSE` file, and GitHub reports no detected license for the project.

Solidity sources under `contracts/` carry `SPDX-License-Identifier: MIT`. That tag covers those files. It is not a grant for the rest of the tree. Icon files under `public/icons/assets/` keep their own notices in `public/icons/assets/LICENSES.md`.
