# Resolution policy

**Beta. Applies at launch.** There is no dispute module. Every market is resolved by an admin wallet or Safe controlled by the Polysium team, against a public source stored on the market and shown on the market page.

## What every market stores
- The question and rules.
- The public resolution source URL.
- The close time (`endTime`). Trading can continue until the resolver settles. Settlement itself cannot happen before `endTime`.
- The resolver address.

## Timeline
1. Open. Trading is live, subject to caps and the pause switch.
2. After `endTime`, the resolver calls `settle(id, winner)` or `settleScalar(id, fraction)` for a binary scalar, or `voidMarket(id)`.
3. Holders call `redeem`. Winning shares pay from the locked collateral. A void splits the remaining collateral across every outcome token.

## Who can resolve testnet
The address passed as `RESOLVER` at deploy. If unset, that is the deployer key. The owner can later call `setResolver` and point the market at a Safe. Only that address (or the owner, for void and for changing the resolver) can settle.

## Trust and limits
The resolver is a team-controlled address. A final result is stored onchain. There is no onchain dispute. Caps and pause limit exposure. A dispute module is not live.
