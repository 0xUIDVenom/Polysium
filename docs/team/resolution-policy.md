# Resolution policy

**Beta. Applies at launch.** There is no dispute module. Every market is resolved by an admin wallet or Safe controlled by the Polysium team, against a public source stored on the market and shown on the market page.

## What every market stores
- The question and rules.
- The public resolution source URL.
- The close time (`endTime`). Buy, sell, and split revert at `endTime`. Merge stays available so a complete set can still be unwound. The owner or the resolver can call `closeMarket` to set `endTime` to now when a barrier market is already decided.
- The resolver address.

## Timeline
1. Open. Trading is live, subject to caps and the pause switch, and only before `endTime`.
2. At `endTime`, trading stops. The resolver calls `settle(id, winner)` or `settleScalar(id, fraction)` for a binary scalar, or `voidMarket(id)`. `settle` cannot run before `endTime`. `closeMarket` moves `endTime` forward so a decided market can be settled without waiting out the printed date.
3. Holders call `redeem`. A winning share pays 1 collateral unit. A losing share pays 0.

## Void
A void pays `1/N` of a collateral unit per share of every outcome. On a binary market that is 0.5 per Yes share and 0.5 per No share. It is not a refund of what the holder paid. A Yes share bought at 0.9 still redeems 0.5. No fee is charged on a void. Only the resolver can void. Before `endTime`, void is allowed only when nobody but the creator's seed inventory holds shares.

## Who can resolve testnet
The address passed as `RESOLVER` at deploy. If unset, that is the deployer key. The owner can later call `setResolver` and point the market at a Safe. Only the resolver can settle or void.

## Trust and limits
The resolver is a team-controlled address. A final result is stored onchain. There is no onchain dispute. Caps and pause limit exposure. A dispute module is not live.
