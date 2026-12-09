# Security notes for the auditor

These contracts are not audited. The owner deploys them from `/admin/deploy` and signs every transaction.

## What was verified on 9 Dec 2026

- Uniswap v4 PoolManager `0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1` has code. The hookless HYPE/USDC 0.30% pool id `0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc` matches the pool key. A quoter call returned 58.803725 USDC for 1 HYPE and 5859.40 USDC for 100 HYPE.
- Plumb HYPE/USD `0x57A7884425461c809B2a65eD05f8564b5c481F2f` has code, but `updatedAt` was 5 Dec 2026. ETH, BTC and USDC on the same system were similarly stale. The HyperCore precompile `0x800` has no code. Rounds do not read Plumb.

## Price

`Rounds` samples `sqrtPriceX96` from PoolManager storage and keeps a 32-point ring. The settlement price is the time-weighted average over 5 to 10 minutes. A sample closer than 30 seconds is ignored. A gap above 2 minutes makes the window stale and the round refunds.

This is not a Uniswap v3 observation array. The HYPE/USDC pool is hookless, so v4 stores no TWAP. Anyone can push the spot price and `record()` it. A 30-second print does not replace the whole average. Holding the manipulated price for the full window does. The cost is the loss to arbitrage against the pool's liquidity. Thin pools are cheap to move. The contract refuses to settle when active liquidity is below the minimum stored for that asset. The owner should set a lower per-wallet cap on thin assets. See `docs/ROUNDS-ASSETS.md`.

KNTQ and MONTRA pools are not USDC pools. The first version prices an asset from a single pool's raw ratio scaled as if the quote were USDC. Do not add a KNTQ-quoted or HYPE-quoted asset until the pricer is told which quote token it is. HYPE, added as currency0 of the USDC pool, is the supported shape.

## Money

- Bets and the swap fee are USDC held by `Rounds`. There is no owner withdraw.
- `donate` increases that asset's bonus. The bonus is added to the next pot that settles with both sides filled. A refund leaves the bonus in place.
- A one-sided round refunds the only side. A stale window refunds both sides.
- The keeper receives at most 0.05 USDC, and at most 1% of the pot, and only when the round settles to Up or Down. That payment is the keeper reward, not the swap fee.
- Division dust stays in the contract. It is not swept to a wallet.
- Each asset has its own wallet cap, global cap and pause. A global pause blocks new bets. Claims and settlement stay open.

## Tests

`RoundsAndSwapTest` covers the live-pool price conversion, a short spot spike, a full-window move, stale refunds, one-sided refunds, the keeper cap, the wallet cap, pause, and reentrancy on `transferFrom`. The HYPE-to-USDC swap is not in this branch.
