import { defineChain } from "viem";
import deployed from "../../public/deployments/99901.json";

/**
 * Kinetiq Elysium. Do not import `elysiumTestnet` from `viem/chains`:
 * that export is Vulcan Forged Elysium (chain 1338, LAVA).
 */
export const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: {
    default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
});

export const elysiumTestnet = defineChain({
  id: 99801,
  name: "Elysium Testnet",
  testnet: true,
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://testnet-rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: {
    default: { name: "Elysium Testnet Explorer", url: "https://elysium.kinetiq.xyz/testnet-explorer" },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
});

function addr(name: string): `0x${string}` | "" {
  const value = (import.meta.env[name] as string | undefined)?.trim() ?? "";
  return /^0x[a-fA-F0-9]{40}$/.test(value) ? (value as `0x${string}`) : "";
}

export const chainTarget = ((import.meta.env.VITE_CHAIN as string | undefined) ?? "testnet").toLowerCase();
export const activeChain = chainTarget === "mainnet" ? elysium : elysiumTestnet;

function deployedAddr(value: string): `0x${string}` | "" {
  return /^0x[a-fA-F0-9]{40}$/.test(value) ? (value as `0x${string}`) : "";
}

export const exchangeAddress = addr("VITE_EXCHANGE_ADDRESS") || (chainTarget === "mainnet" ? deployedAddr(deployed.exchange) : "");
export const quoteAddress = addr("VITE_QUOTE_ADDRESS") || (chainTarget === "mainnet" ? deployedAddr(deployed.quote) : "");
export const feeReserveAddress =
  addr("VITE_FEE_RESERVE") || (chainTarget === "mainnet" ? deployedAddr(deployed.feeReserve ?? "") : "");
export const swapHelperAddress =
  addr("VITE_SWAP_HELPER") || (chainTarget === "mainnet" ? deployedAddr(deployed.swapHelper ?? "") : "");
export const roundsAddress = chainTarget === "mainnet" ? deployedAddr(deployed.rounds ?? "") : "";
export const twapSourceAddress = chainTarget === "mainnet" ? deployedAddr(deployed.twapSource ?? "") : "";
export const exchangeConfigured = Boolean(exchangeAddress && quoteAddress);
export const mainnetBeta =
  chainTarget === "mainnet" && String(import.meta.env.VITE_MAINNET_BETA ?? "true").toLowerCase() !== "false";

export const rpcUrl =
  (import.meta.env.VITE_ELYSIUM_RPC_URL as string | undefined)?.trim() ||
  (import.meta.env.VITE_RPC_URL as string | undefined)?.trim() ||
  activeChain.rpcUrls.default.http[0];

export const walletConnectProjectId =
  (import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined)?.trim() || "";

/** USDC on Elysium mainnet (99901). pUSD only on Elysium testnet (99801). */
export const COLLATERAL_SYMBOL = activeChain.id === 99801 ? "pUSD" : "USDC";
export const COLLATERAL_DECIMALS = 6;

const deployRaw = (import.meta.env.VITE_DEPLOY_BLOCK as string | undefined)?.trim() || "";
const fileBlock = chainTarget === "mainnet" ? String(deployed.deployBlock ?? "0") : "0";
export const deployBlock = /^\d+$/.test(deployRaw) ? BigInt(deployRaw) : /^\d+$/.test(fileBlock) ? BigInt(fileBlock) : 0n;
