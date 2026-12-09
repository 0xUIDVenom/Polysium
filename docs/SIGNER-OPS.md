# Signer operations

This service is not used by the current app. This launch does not trade against a vault or a fee collector, and the trading fee is 0. The notes below are for a later price feed. Do not point production traffic here.

Three processes sign HIP-4 mids for a price feed that is not deployed. Each process holds one key. A trade needs 2 of the 3 signatures. The feed checks the EIP-712 type `Quote` (market id, price in basis points, observed time, nonce, epoch). That is the price message.

Nothing in this service broadcasts a transaction.

## Keys

On the server, from `services/signer`:

```bash
npm ci
node generate-keys.mjs ./secrets
```

The command prints three public addresses and writes `secrets/signer-1.env`, `signer-2.env`, and `signer-3.env`. Those files contain the keys. They are gitignored. Do not copy them into chat, logs, or the repo. Put the public addresses into `src/config/addresses.mainnet.json` when you are ready to publish the set.

You can also point a process at a key file instead of an inline env value:

```bash
SIGNER_KEYFILE=/run/secrets/signer-1.key
```

The file is one hex private key, mode `600`.

## Run

Shared settings (info URL, chain id, feed address) can live in each env file. `FEED_ADDRESS` is the PolysiumPriceFeed. Until it is deployed, `/health` still answers and quotes use epoch `1` with a zero verifying contract, so they will not pass the feed.

```bash
docker compose up --build
```

| Signer | URL |
| --- | --- |
| 1 | http://127.0.0.1:8787 |
| 2 | http://127.0.0.1:8788 |
| 3 | http://127.0.0.1:8789 |

`GET /health` returns the public address, how many quotes are cached, and the last error. It never returns a key. Docker uses that path as the healthcheck.

`GET /quote?outcome=123` returns the latest signature for HIP-4 outcome 123. `GET /quotes` returns the cache. The YES book read is coin `#outcome*10` on `POST https://api.hyperliquid.xyz/info` with `{"type":"l2Book","coin":"#..."}`. Outcome ids come from `{"type":"outcomeMeta"}`. The process refreshes every 5 seconds (`SIGN_INTERVAL_MS`).

The front end calls two signers and attaches both signatures to the trade. Signatures must be sorted by signer address, low to high, which is the order the feed recovers.

## What a quote contains

```json
{
  "primaryType": "Quote",
  "domain": { "name": "PolysiumPriceFeed", "version": "1", "chainId": 99901, "verifyingContract": "0x..." },
  "message": { "marketId": "123", "priceBps": 5280, "observedAt": "0", "nonce": "0", "epoch": "1" },
  "signature": "0x...",
  "signer": "0x..."
}
```

`priceBps` is the book mid in basis points, clamped to 50–9950 (0.5¢–99.5¢). A book wider than 5 cents is skipped.

## If a key leaks

Rotate the signer set on the price feed. That change waits 48 hours, then the epoch increments and old quotes stop matching.
