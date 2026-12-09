# Security notes for the auditor

These contracts are not audited. The owner deploys them from `/admin/deploy` and signs every transaction. Nothing in this branch is deployed.

## No usable oracle on chain 99901

Checked on 9 Dec 2026:

- HyperCore precompile `0x0000000000000000000000000000000000000807` returns `0x`.
- Precompilisium `0x080790fa5D297F2B619EC09d5E73E4fE081e0807` reverts with Stale.
- Plumb HYPE/USD `0x57A7884425461c809B2a65eD05f8564b5c481F2f` last updated 5 Dec 2026, about 3.8 days earlier.
- Pyth, Stork, RedStone and Chainlink have no code on this chain.

Rounds do not read any of those.

## Primary price: two pool averages

`ClTwapSource` calls `observe()` on two concentrated-liquidity pools and converts the average tick to USD per token.

HYPE, checked live:

| Pool | Address | What it is | Cardinality | 5-minute tick |
| --- | --- | --- | --- | --- |
| Ramses | `0xD329b88BA62483918c3F6c9421178345cF9EEBc2` | WHYPE/USDC, token0 USDC, token1 WHYPE | 2000 | 235534 |
| Aerodrome | `0x97796D80b6A1db78632f7451196b04f307329EB6` | Slipstream clone of `0x1642634c8cb1c9f1b84c9a1a08534f8c3f4e89f8` | 2400 | 235533 |

The two averages differed by about one tick, which is about one basis point. `observe([0, 1800])` succeeded on Ramses, so the stored history already covers 30 minutes.

If `observe` reverts, or either pool's active liquidity is below the owner-set minimum, or the two prices differ by more than the owner-set bound, `consult` returns false and the round refunds. The bound must be from 1 to 200 bps. It is typed on the admin page. 50 bps is the figure to consider. The check does not catch a move that shifts both pools together.

`increaseObservationCardinalityNext(uint16)` exists on both pools and simulated cleanly. These two pools do not need a larger cardinality for a 5-minute window. For a new pool, the owner calls that function on each pool before listing the asset, with a cardinality large enough to cover the window plus the delay until someone settles. A failed `observe` refunds rather than using spot.

## Fallback: signed prices, off by default

`SignedPriceSource` deploys with `enabled = false`, threshold 0, and no signer keys. This repository does not generate or store a signer key. The owner can later add keys, set k, and enable it. A price then needs k distinct signatures over chain id, the source address, the asset id, the price, and the exact round timestamp. One signature cannot be counted twice. The source ignores signatures older than its max age (10 minutes, owner-capped at 30).

## Betting tail

Elysium produced 30 blocks in 3 seconds, and two consecutive blocks shared a timestamp. Closing "one timestamp unit" early is not one block. Bets revert once `block.timestamp + 60 seconds` reaches the round end. That is hundreds of blocks, and it is the observation tail: no bet lands while the window is finishing. Settlement still waits for the full 5 minutes and reads `observe` across that whole window.

## KNTQ is not listed

KNTQ `0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0` has Aerodrome pools whose `observe([0, 300])` succeeds. The liquid ones are not a pair of USDC pools: `0x4D5CCA6bF05aF4Fd6C59714B2F7CAa6DbFeeCA79` (KNTQ/USDC, spacing 200) and `0x5ecB73050f35D8bD67231512C3bef91ad0b3dcc7` (KNTQ/WHYPE, spacing 200). Two other KNTQ pools had zero liquidity. There is no second USDC average to compare, so KNTQ is not a launch asset. The owner can add it later from `/admin/deploy` once a second comparable pool exists. Memecoins are not listed.

## Money

- Bets are USDC held by `Rounds`. There is no owner withdraw.
- `donate` increases that asset's bonus. The bonus is added to the next pot that settles Up or Down. A refund leaves the bonus in place.
- A one-sided round refunds. A source that returns false, or reverts, refunds.
- The keeper receives at most 0.05 USDC and at most 1% of the pot, only when the round settles Up or Down.
- Division dust stays in the contract.
- Each asset has its own wallet cap, global cap, pause, and price source. A global pause blocks new bets. Claims and settlement stay open.

## Tests

`RoundsAndSwapTest` covers a paid winner with the keeper cap, a one-sided refund, a stale-price refund, reentrancy on `transferFrom`, the wallet cap, pause, the 60-second close, two pools that agree, a 60-second spike that stays inside 50 bps, an 80-tick gap that refuses, an `observe` revert that refunds, and a signed source that stays off until the owner sets two keys and turns it on.
