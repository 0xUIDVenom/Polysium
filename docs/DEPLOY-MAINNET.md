# Deploy Polysium on Elysium mainnet

You sign this yourself. The deploy scripts never read a private key and they never broadcast unless you pass `ledger` or `interactive`.

Chain: Elysium mainnet, id `99901`.
RPC: `https://rpc.elysium.kinetiq.xyz`.
Explorer: `https://elysium.kinetiq.xyz/explorer`.
Gas token: HYPE.

The quote token is USDC at `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`. The script checks `decimals() == 6` and stops if that is not true. A live read on 8 Dec 2026 returned 6 decimals. Gas price that day was about 0.501 gwei.

## What you sign

1. One transaction that deploys `PolysiumExchange`.
2. Up to two transactions that set the global cap and the wallet cap, if you override the defaults.
3. One `transferOwnership` only if `OWNER` is not the address that is signing. For the test phase, leave `OWNER` and `RESOLVER` unset so both stay on the signer.
4. One USDC `approve`, then one `createMarket` per selected market. The list is `deployments/markets-99901.json`. Prices and end times come only from that file. The script refuses unless you set `MARKETS=id1,id2` or `TIER=0`. It does not create every row. Five-minute Up/Down rows are skipped unless `INCLUDE_UPDOWN=true`. A testnet rehearsal uses the same script on chain 99801 with `deployments/markets-99801.json` and `CONFIRM_TESTNET=polysium-testnet-99801`.

Tier 0 is four HYPE markets: at or above $56 and $64 on Dec 15, $60 on Dec 22 (opening price 0.46), and $58 on Dec 31. `TIER=0` creates those four. `SEED-PLAN.md` was not in this checkout, so the other opening prices are the `yes` field from `src/data/launch-catalog.json` (for example BTC Dec 15 is 0.48). The three HYPE strikes that are not in that file open at 0.50. Edit the JSON before you sign if you want different openings.

Defaults, each overridable by env before you sign:

| Env | Raw (6 decimals) | Meaning |
| --- | --- | --- |
| `SEED` | `750000000` | $750 of USDC per market |
| `MARKET_CAP` | `5000000000` | $5,000 open-interest cap per market |
| `GLOBAL_CAP` | `50000000000` | $50,000 across every market |
| `WALLET_CAP` | `1000000000` | $1,000 per wallet per market |

You pick the final numbers at deploy. The contract still rejects a seed under $100. Two presets sized for five markets:

```bash
# $250 seed
SEED=250000000 MARKET_CAP=2500000000 WALLET_CAP=250000000 GLOBAL_CAP=12500000000

# $500 seed
SEED=500000000 MARKET_CAP=5000000000 WALLET_CAP=500000000 GLOBAL_CAP=25000000000
```

Tier 0 is four markets, so those seeds need $1,000 or $2,000 of USDC, inside the caps above.

## How much HYPE

A dry-run on 8 Dec 2026, against the live RPC, estimated a max fee of about 1.0003 gwei (base fee about 0.500 gwei):

- Exchange deploy: 5,120,163 gas, about 0.00512 HYPE.
- Nineteen market creates, including the stand-in quote used by the dry-run: 22,751,202 gas, about 0.0228 HYPE.

Together that is about 0.028 HYPE. Hold **0.5 HYPE** on the signer so a fee spike does not stall the run. You also need **$14,250 USDC** on that same address for the default seeds (or less, if some markets are skipped or you lower `SEED`).

## Dry-run (no signature, no broadcast)

From the repo root, with `PRIVATE_KEY` unset:

```bash
unset PRIVATE_KEY
bash scripts/deploy-mainnet.sh dry-run
bash scripts/deploy-mainnet.sh dry-run markets
```

The first simulates the exchange deploy against the live USDC and checks `decimals() == 6`. The second checks that same USDC, then simulates the nineteen creates. Foundry does not replay a cheatcode balance onto the live USDC proxy, so the no-exchange dry-run mints a 6-decimal stand-in token inside the broadcast and deploys a temporary exchange against it. A real `markets` run uses your USDC and the `EXCHANGE` you set. Neither dry-run writes `99901.json`. If `PRIVATE_KEY` is set, the script exits before Foundry starts.

## Deploy for real

```bash
unset PRIVATE_KEY
bash scripts/deploy-mainnet.sh ledger
```

Or `interactive` if you are typing the key into Foundry's prompt on your own machine. Foundry then broadcasts and tries `--verify` against `https://elysium.kinetiq.xyz/explorer/api`. If the explorer rejects the verify call, the contracts are still deployed. Check them on the explorer and verify later. Do not treat a verify failure as a failed deploy.

The script writes the addresses to both of these files, and only after a real broadcast:

- `public/deployments/99901.json` (the frontend reads this)
- `deployments/99901.json`

Commit those files, set `VITE_CHAIN=mainnet`, and deploy the site. Leave the address env vars empty so the site uses the JSON. The banner "Mainnet beta, low caps" stays up until you set `VITE_MAINNET_BETA=false`.

## Create the markets

```bash
export EXCHANGE=0xYourExchange
bash scripts/deploy-mainnet.sh ledger markets
```

`EXCHANGE` is required for a real run. The signer must hold the seed USDC. The script approves the exchange, then creates each market that is still open.

## Pause and close

The owner (and, for close, the resolver) can call these on the exchange. Use the explorer's write UI or `cast` with `--ledger`.

- `setPaused(true)` stops new buys and splits. Merges, sells, and redeems stay open so people can exit.
- `setPaused(false)` opens buys again.
- `closeMarket(marketId)` only stops trading. The owner or the resolver can call it. It sets the end time to now and does not pick a winner.
- `settle(marketId, winner)` is what resolves the market, and only the resolver can call it, after the end time. The winning outcome index is `0` or `1` on these binaries.
- `setGlobalCap` and `setWalletCap` change the test caps. A wallet cap of `0` turns that cap off.

## Before you open it to the public

- Move `OWNER` to a Safe with `transferOwnership`, then accept from the Safe.
- Point `RESOLVER` at the operations key or contract you actually want settling markets.
- Raise `GLOBAL_CAP`, `WALLET_CAP`, and each market's cap, or set the wallet cap to 0.
- Set `VITE_MAINNET_BETA=false` once the caps match a public launch.
- Keep the deploy key offline after the Safe owns the contract.
