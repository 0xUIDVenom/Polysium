# Social storage

Comments, follows, and profile edits are stored only when `DATABASE_URL` is set. Without it, the app shows empty lists. It does not invent users, comments, or PnL.

Use Neon or Vercel Postgres. The same URL the app already uses for migrations is enough.

```bash
DATABASE_URL=postgres://user:password@host/db
```

`npm run build` applies `migrations/0001_social.sql` and `migrations/0002_social_profile.sql` when that variable is present.

A comment or profile edit is an EIP-191 message signed by the wallet. The server checks the signature, strips HTML, and limits a wallet to one comment every 15 seconds. Nothing is posted to X automatically. Share buttons only open an X intent.

X linking uses Privy when `VITE_PRIVY_APP_ID` is set. The app does not ship an app id of its own. If that variable is empty, the profile page skips the X link control and still shows a handle that was saved with a wallet signature.
