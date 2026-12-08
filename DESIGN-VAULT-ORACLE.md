# Vault and HIP-4 oracle

Polysium no longer has to warehouse a constant-product pool to show a price. A signed Hyperliquid HIP-4 mid is the price. The vault is the counterparty, and it is allowed to start empty.

## What a trade is

A trader's transaction carries a quote signed by 2 of 3 keys. The price feed checks the signature, the chain, the domain, a rising nonce, and the clock: the quote cannot be more than 45 seconds old or more than 5 seconds ahead, and it cannot be older than the last quote that market accepted. The signed probability is clamped into 0.5¢–99.5¢. The fill itself has to land within 3¢ of that mid. The vault leans the fill against its own inventory, but only inside that band.

Buying one Yes share locks 1 USDC. The trader pays the price. The vault pays the rest and keeps the No. The fee is 2% of what the trader pays: 1% stays in the vault, and 1% is the treasury share. By default the treasury share is left in the vault too, so fees compound for depositors. The owner can point it at a treasury address later.

Trading stops at the market's close, and 60 seconds earlier when that cutoff is set. A freeze lasts at most 6 hours and then expires. Withdrawals, merges, and redemptions after settlement keep working through a freeze.

## The vault starts at zero

There is no seed. With nothing in the vault, the size cap is zero and a trade reverts. The interface says the vault is empty and funded by $POLYSIUM fees.

Two things raise NAV without minting shares:

- `fund()`, which pulls USDC and leaves it as cash. The fee sink is the caller that matters.
- The vault's half of the trading fee.

Deposits do mint shares. The share price uses an ERC-4626-style virtual offset, and the contract is born holding dead shares that nobody can redeem. A donation while no person has deposited cannot be bought for one wei. The test deposits 1 USDC against a 1,000 USDC donation and gets back less than that 1 USDC after the exit fee.

Withdrawals use a conservative value. A fresh position is marked inside the band, on the side that pays the leaver less. A stale or closed position is marked at zero, and the withdrawal does not revert. Deposits refuse while a position is stale, so nobody can buy shares against a made-up value. An exit fee of 0.5% stays in the vault.

Each market's exposure is capped at a tenth of the vault's cash. A wallet is capped as well. Both are there so a few hundred dollars of deposits cannot be picked off in one clip.

## The sink

Creator fees on Montra are pull-based. The launch hook `0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC` pays native HYPE only when `msg.sender` is the pool's recipient, and it pays that HYPE with a normal call (enough gas for a contract to write storage). `VaultFeeSink` is the recipient. Anyone may call `claimMontra(poolId)`, which calls the hook and keeps the HYPE here. A 50/50 launch uses a FeeSplitter as the hook recipient instead; anyone calls `distribute()` on it, then `collectSplit` on the sink collects this contract's slot. The sink still has no owner and no withdrawal. The only way value leaves is USDC sent into `vault.fund()`, which mints no shares. Every such transfer emits `Funded`. Native HYPE is swapped on the canonical Uniswap v3 0.05% WHYPE/USDC pool. The minimum output is the 30-minute TWAP minus 1%, and a keeper can only do that once every 15 minutes, for 0.1 to 5 HYPE.

The address is `0x66aAbb2bd5BDaD06Cd9956583D191e9a541546b5`. Do not paste `0x4499aB4fec372f19B09a2a89a8535d2C2CD1dED0` or `0x2443C738edacFC4d6Df06ff50C50d34Ed83A00CE`. The first cannot call Montra. The second locked the vault in one shot. The setter now queues a vault and applies it in a second transaction, and can do that again. The salt is unchanged. The bytecode pin is in `contracts/SINK.lock.json`.

Diogenes has no collector. Their creator fees land in an EOA, and the team deposits them by hand and receives vault shares. On the day this was checked, that wallet held about 94% of the shares and can withdraw them. Ours cannot: the sink never receives shares.

## Settlement

After the market's close time, anyone can post a result signed by the same 2-of-3 set. It sits for 24 hours. A newer signed result replaces it and restarts the clock. Then anyone finalizes, the vault's winning inventory becomes cash, and holders redeem 1 USDC per winning share.

A challenge bond, scaled in USDC, with a timeout refund, is not in this cut. A free replacement can delay finality. That is the known gap, and it is the next piece, not this one.

## What is better than Diogenes, and what is not

Better:

- Two of three signers, not one. Changing the set or the owner of the price feed waits 48 hours. Diogenes transfers ownership immediately.
- A freeze expires. Theirs stays until someone turns it off.
- The vault can be empty. Diogenes needs deposits before the first trade, and the team's deposits are shares they can pull.
- Creator fees cannot be withdrawn by the person who earned them. They can only raise NAV.
- A stale market does not freeze withdrawals. Diogenes v1 reverted. Their v2 marks the position at zero on the way out, which is the rule we use.
- Dead shares plus a virtual offset. A first depositor cannot scoop a donation.

Not better, on purpose, tonight:

- No peer-to-peer book and no parlays. Both work with an empty vault and are the follow-up. The vault-only path is what can ship while the other agent is on the deploy, Privy, and social work.
- No challenge bond yet.
- The signer reference can hold more than one key so a local 2-of-3 quote is possible. Production should split the keys. The service reads Hyperliquid `outcomeMeta` and `l2Book` for coin `#outcome*10`.

## HIP-4 precompile, not live

Checked on 8 Dec 2026. Elysium mainnet (chain 99901, block 20,301,487) and testnet (chain 99801, block 35,090,368) do not serve Hyperliquid's HIP-4 reads.

HyperEVM (chain 999) does. `eth_call` to `0x0000000000000000000000000000000000000814` with `abi.encode(uint32 outcome)` returns three words: `status`, `settledValue` (1e8 = 1.0), `question`. A call for outcome 1 returned status 3 (settled and pruned) and `question = 2^32-1`. `eth_getCode` on that address is still `0x`, because a precompile is not bytecode.

On both Elysium chains the same call to `0x814`, and the same empty-code check for `0x800`, `0x806`, `0x80c`, `0x815`, `0x0e16`, and `0x3333…3333`, returns empty `0x`. Cast warns that the contract code is empty. The Nitro precompiles are present: `0x64` has code `0xfe` and `arbOSVersion()` returns 116. So the RPC can see a real precompile. The HyperCore ones are not among them. Kinetiq's own write-up still says the market-data precompile and `ElysiumCoreWriter` ship in a later ArbOS upgrade, and that the address and ABI are not published.

The signed 2-of-3 feed stays the price and the result. When a precompile exists, it becomes a drop-in in front of that feed:

- The feed owner queues a precompile address and the call shapes. The queue waits 48 hours, the same timelock as signer rotation. Until it executes, the address stays zero and every trade uses the signed quote.
- A read is `staticcall` with `abi.encode(uint32 outcome)`, no function selector, matching HyperEVM `0x814` for settlement. The mid, once Kinetiq publishes it, is the outcome book's best bid and offer (HyperEVM reads that book through the BBO precompile using asset id `100_000_000 + 10 * outcome + side`). The queued address is whatever Kinetiq actually ships, not a hardcoded `0x814`.
- If the call returns empty, reverts, or the included timestamp is older than 45 seconds, the trade uses the signed quote. A settled read (`status == 2`) finalizes the market with `settledValue` and does not need signers. Status 3 (pruned) does not.

## Risks that remain

The signers, and the Hyperliquid API they read, are trusted inside the 3¢ band and the 45-second window. A leaked key inside that window can move the mid, not invent a price outside the clamp. After the set rotates, old quotes die because the epoch is part of the signature.

The TWAP that protects the sink can be leaned on for 30 minutes by someone willing to trade the WHYPE pool. The 1% floor, the 15-minute gap, and the 5 HYPE cap bound that. USDC in the sink is not swapped. It is pushed.

Withdrawals during a stale market are cheap for the person leaving and generous to the people who stay, if the position later recovers. That is the trade for not getting stuck.

The 24-hour result window can be reset by another valid signature until a bond exists.

Nothing here was broadcast. At the gas price on Elysium when this was measured, 0.5003 gwei, deploying the sink, the feed, and the vault and opening 20 markets is about 8.20 million gas, or 0.0041 HYPE.

| Step | Gas | HYPE |
| --- | ---: | ---: |
| Fee sink | 1,977,677 | 0.000989 |
| Price feed | 1,447,136 | 0.000724 |
| Vault | 2,536,341 | 0.001269 |
| 20 markets | 2,238,860 | 0.001120 |
| Total | 8,200,014 | 0.004102 |

`contracts/script/EstimateLaunch.sh` reads the live gas price and repeats the measurement. It does not broadcast.
