import { defineChain } from "viem";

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

export const exchangeAddress = addr("VITE_EXCHANGE_ADDRESS");
export const quoteAddress = addr("VITE_QUOTE_ADDRESS");
export const exchangeConfigured = Boolean(exchangeAddress && quoteAddress);

export const rpcUrl =
  (import.meta.env.VITE_ELYSIUM_RPC_URL as string | undefined)?.trim() ||
  (import.meta.env.VITE_RPC_URL as string | undefined)?.trim() ||
  activeChain.rpcUrls.default.http[0];

export const walletConnectProjectId =
  (import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined)?.trim() || "";

export const COLLATERAL_SYMBOL = (import.meta.env.VITE_COLLATERAL_SYMBOL as string | undefined)?.trim() || "pUSD";
export const COLLATERAL_DECIMALS = 6;

const deployRaw = (import.meta.env.VITE_DEPLOY_BLOCK as string | undefined)?.trim() || "0";
export const deployBlock = /^\d+$/.test(deployRaw) ? BigInt(deployRaw) : 0n;
