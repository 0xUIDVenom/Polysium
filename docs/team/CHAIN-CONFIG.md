# Polysium chain config (Elysium) — Wallet & Chain
Updated 9:15 AM PT, Dec 8 2026. Live-checked today via JSON-RPC on both public RPCs (eth_chainId, eth_blockNumber, eth_gasPrice, eth_getCode Multicall3).

## Chains
| | Testnet | Mainnet |
|---|---|---|
| Chain id | 99801 (0x185d9) | 99901 (0x1863d) |
| Public RPC | https://testnet-rpc.elysium.kinetiq.xyz | https://rpc.elysium.kinetiq.xyz |
| Native currency | HYPE, 18 decimals | HYPE, 18 decimals |
| Explorer (official docs) | https://elysium.kinetiq.xyz/testnet-explorer | https://elysium.kinetiq.xyz/explorer |
| Explorer (chainlist / Blockscout host) | https://testnet.elysium.kinetiq.xyz | https://elysium.kinetiq.xyz |
| Multicall3 | 0xcA11bde05977b3631167028862bE2a173976CA11 | same |
| Settles to | HyperEVM testnet (998) | HyperEVM (999) |
| Bridge UI | https://testnet.elysium.kinetiq.xyz/bridge | https://elysium.kinetiq.xyz/bridge |

Public RPC is shared/rate-limited: use an Alchemy/Chainstack/Quicknode endpoint via env (`VITE_ELYSIUM_RPC_URL`) for prod, public RPC as fallback.

Do NOT import `elysiumTestnet` from `viem/chains` — that is Vulcan Forged Elysium (1338, LAVA). Define our own. The app copies the definitions in `src/lib/chains.ts`.

## Add / switch chain flow
1. Read `eth_chainId`. If equal to target → done.
2. `wallet_switchEthereumChain({ chainId: '0x185d9' | '0x1863d' })`.
3. On error code 4902: `wallet_addEthereumChain`, then re-check chainId.
4. Error 4001 = user rejected → show "Switch to Elysium to continue" + retry button, never loop prompts.
5. With wagmi: `useSwitchChain()` does steps 2–3 when the chain is in config; still handle 4001.
6. Every write must assert `chainId === target` right before sending.
7. Target chain comes from `VITE_CHAIN=testnet|mainnet`.

## Funding test wallets (testnet HYPE)
- Kinetiq faucet: https://testnet.elysium.kinetiq.xyz/faucet
- Quicknode faucet: https://faucet.quicknode.com/elysium/testnet
- Both faucets reportedly require the claiming wallet to hold a small real balance as anti-bot.
- Test collateral is the pUSD token this repo deploys. `drip()` mints 1,000 pUSD per hour. The owner can also `mint`.

## Mainnet funding (users)
HYPE bridges 1:1 from HyperEVM via https://elysium.kinetiq.xyz/bridge. Collateral candidate is USDC on Elysium. The address is not hardcoded. The owner confirms it and passes `QUOTE_TOKEN` to the mainnet script.
