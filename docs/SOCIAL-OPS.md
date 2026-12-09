# Social storage

Comments, callouts, and wallet sessions are stored when `POSTGRES_URL` or `DATABASE_URL` is set. Use Neon (Vercel Marketplace) or any Postgres. `npm run build` applies `migrations/0001_social.sql`, `migrations/0002_social_profile.sql`, and `migrations/0003_social_layer.sql` when `DATABASE_URL` is present. Point `DATABASE_URL` at the same database as `POSTGRES_URL` if the host only injects one of them into the build.

| Variable               | Where  | Purpose                                                                                                                                                                                                                                 |
| ---------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         | server | Postgres connection string. Also the migrator.                                                                                                                                                                                          |
| `POSTGRES_URL`         | server | Accepted alias. Used when `DATABASE_URL` is empty.                                                                                                                                                                                      |
| `ELYSIUM_RPC_URL`      | server | RPC for badges and call snapshots. Defaults to `https://rpc.elysium.kinetiq.xyz`.                                                                                                                                                       |
| `SIWE_DOMAINS`         | server | Comma-separated SIWE allowlist. Defaults to `polysium.app,www.polysium.app`. Localhost is added only when both `VERCEL_ENV` and `NODE_ENV` are not `production`. Production rejects `http://` origins and sets `Secure` on the cookies. |
| `VITE_CHAIN`           | build  | `mainnet` reads the exchange in `public/deployments/99901.json`.                                                                                                                                                                        |
| `VITE_ELYSIUM_RPC_URL` | build  | Browser RPC. The server does not read this.                                                                                                                                                                                             |

No new secret is required. Sign-in is an EIP-191 signature over a one-time nonce. The session token is an httpOnly `SameSite=Lax` cookie named `polysium_session`. It is not a password, email, or phone number.

Without either database URL:

- `VERCEL_ENV=production` serves comments and callouts as **Comments coming soon**. Reads return 200. Writes return 503 JSON. The page does not throw.
- Local dev and Vercel preview use an in-memory store so the UI can be tried. That data disappears when the process stops.

Profit badges are computed from `Traded` and `Redeemed` logs on the exchange, marked at `outcomeBoard` prices, and cached in the server process for 45 seconds. Each badge links to `https://elysium.kinetiq.xyz/explorer/address/`.

The HTTP API is `/api/social/*` (status, auth, comments, calls, leaderboard, chain, admin hide). The owner address `0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd` can hide a comment or call by signing a fresh admin message. A comment or call is plain text: tags are stripped, links are replaced, and a short profanity list is rejected.

Market pages pass a `marketKey`. A later 5-minute rounds page can use the same panel with its own key, for example `round:btc:<windowStart>`.
