import { defineChain, type Chain } from "viem";
import { elysium } from "@/lib/chains";
import { NATIVE_TOKEN } from "@/lib/zerox-proxy";

/**
 * Source chains for Deposit. Chain ids match the 0x supported-chains page.
 * USDC addresses are Circle's published mainnet contracts (6 decimals):
 * https://developers.circle.com/stablecoins/usdc-contract-addresses
 * BSC is not on that list, so it has no preset USDC. Elysium USDC is the
 * quote token in deployments/99901.json and is the buy token, not a sell preset.
 */
const native = NATIVE_TOKEN as `0x${string}`;

export const ethereum = defineChain({
  id: 1,
  name: "Ethereum",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://ethereum.publicnode.com"] } },
  blockExplorers: { default: { name: "Etherscan", url: "https://etherscan.io" } },
});

export const base = defineChain({
  id: 8453,
  name: "Base",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://mainnet.base.org"] } },
  blockExplorers: { default: { name: "Basescan", url: "https://basescan.org" } },
});

export const arbitrum = defineChain({
  id: 42161,
  name: "Arbitrum",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://arb1.arbitrum.io/rpc"] } },
  blockExplorers: { default: { name: "Arbiscan", url: "https://arbiscan.io" } },
});

export const optimism = defineChain({
  id: 10,
  name: "Optimism",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://mainnet.optimism.io"] } },
  blockExplorers: {
    default: { name: "Optimism Explorer", url: "https://optimistic.etherscan.io" },
  },
});

export const bsc = defineChain({
  id: 56,
  name: "BNB Smart Chain",
  nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
  rpcUrls: { default: { http: ["https://bsc-dataseed.binance.org"] } },
  blockExplorers: { default: { name: "BscScan", url: "https://bscscan.com" } },
});

export const polygon = defineChain({
  id: 137,
  name: "Polygon",
  nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
  rpcUrls: { default: { http: ["https://polygon-bor-rpc.publicnode.com"] } },
  blockExplorers: { default: { name: "Polygonscan", url: "https://polygonscan.com" } },
});

export const avalanche = defineChain({
  id: 43114,
  name: "Avalanche",
  nativeCurrency: { name: "Avalanche", symbol: "AVAX", decimals: 18 },
  rpcUrls: { default: { http: ["https://api.avax.network/ext/bc/C/rpc"] } },
  blockExplorers: { default: { name: "Snowtrace", url: "https://snowtrace.io" } },
});

export const hyperEvm = defineChain({
  id: 999,
  name: "HyperEVM",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.hyperliquid.xyz/evm"] } },
  blockExplorers: { default: { name: "HyperEVMScan", url: "https://hyperevmscan.io" } },
});

export const sourceChains = [
  ethereum,
  base,
  arbitrum,
  optimism,
  polygon,
  bsc,
  avalanche,
  hyperEvm,
] as const;

export type DepositToken = {
  id: string;
  label: string;
  address: `0x${string}`;
  decimals: number;
};

export type DepositSource = {
  chainId: number;
  name: string;
  nativeSymbol: string;
  explorer: string;
  tokens: DepositToken[];
};

const USDC: Record<number, `0x${string}`> = {
  1: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  8453: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  42161: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  10: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
  137: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
  43114: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E",
  999: "0xb88339CB7199b77E23DB6E890353E22632Ba630f",
};

function sourceFrom(chain: Chain): DepositSource {
  const tokens: DepositToken[] = [
    {
      id: "native",
      label: chain.nativeCurrency.symbol,
      address: native,
      decimals: chain.nativeCurrency.decimals,
    },
  ];
  const usdc = USDC[chain.id];
  if (usdc) tokens.push({ id: "usdc", label: "USDC", address: usdc, decimals: 6 });
  return {
    chainId: chain.id,
    name: chain.name,
    nativeSymbol: chain.nativeCurrency.symbol,
    explorer: chain.blockExplorers?.default.url ?? "",
    tokens,
  };
}

export const depositSources: DepositSource[] = [
  sourceFrom(elysium),
  ...sourceChains.map((chain) => sourceFrom(chain)),
];

export const stableAddresses: readonly string[] = Object.values(USDC);

export function explorerFor(chainId: number): string {
  const source = depositSources.find((item) => item.chainId === chainId);
  return source?.explorer ?? "";
}

export function txLink(chainId: number, hash: string): string {
  const explorer = explorerFor(chainId);
  return explorer ? `${explorer}/tx/${hash}` : "";
}
