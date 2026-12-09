# Privy login

The app reads `VITE_PRIVY_APP_ID` and does not embed an app id. Vercel sets that variable to the Polysium Privy app. When the variable is missing or empty, Privy stays off: login uses injected wallets only, and profile pages do not offer X linking. The build still succeeds either way.

Trading stays on the Elysium EVM wallet. A linked Solana wallet (Phantom, Solflare, Backpack) is identity only. The account menu says so and shows the Solana address when one is linked. People without an EVM wallet get an embedded Elysium wallet on login.

## Dashboard

In the Privy dashboard for this app:

1. Enable login methods: Google, X (Twitter), email OTP, and wallet.
2. Turn on Google and X OAuth. Add the redirect URLs Privy shows for this app id.
3. Allowed domains: `polysium.app`, `polysium-kaya-6466.vercel.app`, and `localhost`.
4. Embedded wallets: create an Ethereum wallet on login for users who do not already have one. Leave Solana embedded wallets off.
5. Wallet list: MetaMask, Rabby, OKX, Coinbase, WalletConnect, Phantom, Solflare, Backpack.
6. Add Elysium as a custom chain if the dashboard asks for one. Chain id `99901` (mainnet) or `99801` (testnet), RPC from the app env, native token HYPE.

The app already passes the active Elysium chain as `defaultChain` and `supportedChains`.

## Age gate

A visit with no saved choice shows an 18+ dialog. "I'm 18+, enter" and "Leave" are both stored in `localStorage` under `polysium.age.v1`. Leave stays on a left screen and does not open the app. `/terms` is reachable without accepting.
