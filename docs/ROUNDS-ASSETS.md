# Verified Elysium assets

Checked against `https://rpc.elysium.kinetiq.xyz` on 9 Dec 2026. A row is listed only when the token answered `symbol()` and the pool's Uniswap v4 slot0 was non-zero. Dollar liquidity and 24h volume are Dexscreener indexer figures for that pair, not a settlement price. There is no token whose onchain name is "Elysium". KNTQ is Kinetiq's governance token.

| Symbol | Token | Pool id | Quote | Onchain check | Dexscreener liquidity | Dexscreener 24h volume |
| --- | --- | --- | --- | --- | --- | --- |
| HYPE | native | `0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc` | USDC | 1 HYPE quoted 58.803725 USDC; 100 HYPE quoted 5859.40 USDC | see the quote | not used |
| KNTQ | `0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0` | `0xf9b8a9101438145d62c9f03156b203c6c573931167e2d36f9061a32575706c8a` | HYPE | slot0 initialized, liquidity non-zero | $452,962 | $576,891 |
| MONTRA | `0x063F7Cc5339f92a5FD7BaF3D22233044FdA1F327` | `0x3e373dfe40db272433dca58527abac38dbd7acb0b6c92090c202a1eac7272a1d` | KNTQ | symbol MONTRA, 45-byte proxy, slot0 initialized | $1,099,080 | $342,316 |
| BLOB | `0x69E58778c986a036cdF7EE93A18e173BFd47B10B` | `0x8b6f703336e0ced2c577afa636337aa5d451810bd428bed83f2e7e176597ca2b` | KNTQ | symbol BLOB, 7248 bytes of code | $176,059 | $4,753 |
| INDEX | `0xBDF7119C6Fa191Ea0576792910c8db8ca3f0e801` | `0x8e0919ce529292c407a8b350b04cafffafc820b734821ff01060f6d16f851083` | WHYPE | symbol INDEX, slot0 initialized | $21,004 | $30,071 |
| ISOB | `0xADaab8e4C0048D230Dd67C9db920f23c7BF8EB43` | `0xe4ede7726d4a0c3e5ccbd3e7350e0e7144345487dfc5db4f62a7b6a85a105d9a` | MONTRA | symbol ISOB, slot0 initialized | $28,095 | $101,448 |
| IMG | `0x50406a751c7daF490b38E4cA118243C2e3b6FaFc` | `0x15c3f0d94c662f2776e6cbea0a51b711d0b02b303ce6d86a23095a1a4ded4777` | MONTRA | symbol IMG, slot0 initialized | $47,667 | $10,715 |
| ELYSCAN | `0x86f2f8C31E51ec5bBa5D230d266B271A00DeA53a` | `0x13170821ae935b159139740e32f8def31dd3c957e7ef7ffcf346694de4729922` | HYPE | symbol ELYSCAN, slot0 initialized | $6,779 | $1,217 |
| M10 | `0xB97b1A77C2039Addc78b594300C4f69EBBCbA3e2` | `0xc14ad6da01e39123631472a905943cadc2783afda6915724a543706c79d3212d` | HYPE | symbol M10, slot0 initialized | $8,291 | $1,362 |
| MCAT | `0x729fD6d7dfB96ffFa3d6066cB2A53C2c23b9d792` | `0x05740290948d4fe3ca6a3b44b0eb7f8c251e3f63b30a04e6cc94dee07c0ed96b` | HYPE | symbol MCAT, slot0 initialized | $4,609 | $454 |

HYPE rounds use two concentrated-liquidity WHYPE/USDC pools, not the Uniswap v4 pool above. Ramses `0xD329b88BA62483918c3F6c9421178345cF9EEBc2` and Aerodrome `0x97796D80b6A1db78632f7451196b04f307329EB6` both implement `observe()`. Their 5-minute ticks on 9 Dec 2026 were 235534 and 235533. KNTQ has Aerodrome pools that also implement `observe()`, but only one liquid pool is quoted in USDC, so KNTQ is not listed. Memecoins in the table below are research notes, not launch assets.

WHYPE (`0xba876237b0f021a6c6d852d6c26e107997cc5e81`) is wrapped HYPE, not a separate asset. Plumb publishes ETH, BTC, HYPE and USDC only. HYPE `latestRoundData` was last updated 5 Dec 2026, about 3.8 days before this check, so it is not used to settle 5-minute rounds. HyperCore precompile `0x800` has no code.

Several other contracts also use the symbol BLOB. Only the address above was checked. Dexscreener's dollar figures can be wrong. The owner should read `extsload` liquidity again before adding a thin asset, and should set a lower wallet cap when the pool is under about $50,000.
