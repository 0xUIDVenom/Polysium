import marketsFile from "../../deployments/markets-99901.json";
import artifact from "./exchange-deploy.json";

/** The wallet that holds the launch USDC and HYPE. */
export const LAUNCH_OWNER = "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd" as const;
export const LAUNCH_USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65" as const;
export const LAUNCH_CHAIN_ID = 99901;

/** Contract floor. A seed under this reverts SeedTooSmall. */
export const MIN_SEED = 40_000_000n;

export const LAUNCH_IDS = ["hype-ge-60-dec22", "hype-ge-58-dec31"] as const;

/** Live HYPE markets on the exchange: $40 seed, $400 market cap, resolver is the owner wallet. */
export const LIVE_SEED = 40_000_000n;
export const LIVE_MARKET_CAP = 400_000_000n;
/** 16:00 UTC on Dec 31, 2026. Same instant as the live HYPE Dec 31 market. */
export const KNTQ_END_TIME = 1_798_732_800n;
export const KNTQ_RESOLUTION =
  "Resolution source: the KNTQ/USDC price on Kinetiq/HyperEVM at that time.";

export type KntqMarket = LaunchMarket & { strike: string };

export function kntqMarkets(): KntqMarket[] {
  const rules = (strike: string) =>
    `YES if the KNTQ/USDC price on Kinetiq/HyperEVM at 16:00 UTC on Dec 31, 2026 is above $${strike}. A print equal to $${strike} is NO. ${KNTQ_RESOLUTION}`;
  return [
    {
      id: "kntq-above-020-dec31",
      question: "Will KNTQ trade above $0.20 on Dec 31, 2026 at 16:00 UTC?",
      rules: rules("0.20"),
      category: "elysium",
      tag: "KNTQ",
      source: KNTQ_RESOLUTION,
      endTime: KNTQ_END_TIME,
      priceWad: 450_000_000_000_000_000n,
      strike: "0.20",
    },
    {
      id: "kntq-above-015-dec31",
      question: "Will KNTQ trade above $0.15 on Dec 31, 2026 at 16:00 UTC?",
      rules: rules("0.15"),
      category: "elysium",
      tag: "KNTQ",
      source: KNTQ_RESOLUTION,
      endTime: KNTQ_END_TIME,
      priceWad: 720_000_000_000_000_000n,
      strike: "0.15",
    },
  ];
}

/**
 * Gas units from an Anvil fork of Elysium on 9 Dec 2026. eth_gasPrice was 0.50025 gwei.
 * createMarket uses the larger of the two creates. The page multiplies by the live gas price.
 */
export const GAS_UNITS = {
  deploy: 3_801_873n,
  setGlobalCap: 46_414n,
  setWalletCap: 46_081n,
  approve: 56_350n,
  createMarket: 725_651n,
} as const;

export function gasUnitsTotal() {
  return GAS_UNITS.deploy + GAS_UNITS.setGlobalCap + GAS_UNITS.setWalletCap + GAS_UNITS.approve + GAS_UNITS.createMarket * 2n;
}

type MarketRow = {
  id: string;
  question: string;
  rules: string;
  category: string;
  tag: string;
  source: string;
  endTime: number;
  initialPriceWad: string;
  updown: boolean;
};

export type LaunchMarket = {
  id: string;
  question: string;
  rules: string;
  category: string;
  tag: string;
  source: string;
  endTime: bigint;
  priceWad: bigint;
};

export function launchMarkets(): LaunchMarket[] {
  const rows = (marketsFile as { markets: MarketRow[] }).markets;
  return LAUNCH_IDS.map((id) => {
    const row = rows.find((item) => item.id === id);
    if (!row || row.updown) throw new Error(`Missing launch market ${id}`);
    return {
      id: row.id,
      question: row.question,
      rules: row.rules,
      category: row.category,
      tag: row.tag,
      source: row.source,
      endTime: BigInt(row.endTime),
      priceWad: BigInt(row.initialPriceWad),
    };
  });
}

export const exchangeDeployArtifact = artifact as {
  bytecode: `0x${string}`;
  abi: readonly unknown[];
};

export type Caps = {
  ok: true;
  seed: bigint;
  market: bigint;
  wallet: bigint;
  global: bigint;
  approve: bigint;
};

export function parseCap(raw: string): bigint | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text) || text.length > 18) return null;
  try {
    const value = BigInt(text);
    return value > 0n ? value : null;
  } catch {
    return null;
  }
}

/** On chain 99901 every cap is required. Empty or zero is a refusal, not a default. */
export function launchCaps(seed: string, market: string, wallet: string, globalCap: string): Caps | { ok: false; message: string } {
  const seedN = parseCap(seed);
  const marketN = parseCap(market);
  const walletN = parseCap(wallet);
  const globalN = parseCap(globalCap);
  if (seedN === null || marketN === null || walletN === null || globalN === null) {
    return { ok: false, message: "On chain 99901 every cap is required. Leave none empty." };
  }
  if (seedN < MIN_SEED) return { ok: false, message: "Seed is below 40 USDC (40000000)." };
  if (marketN < seedN) return { ok: false, message: "Market cap is below the seed." };
  if (globalN < seedN * 2n) return { ok: false, message: "Global cap is below the two seeds." };
  return { ok: true, seed: seedN, market: marketN, wallet: walletN, global: globalN, approve: seedN * 2n };
}

export function deploymentJson(input: {
  exchange: string;
  feeRecipient: string;
  resolver: string;
  owner: string;
  deployBlock: string;
}) {
  return {
    chainId: LAUNCH_CHAIN_ID,
    exchange: input.exchange,
    quote: LAUNCH_USDC,
    feeRecipient: input.feeRecipient,
    resolver: input.resolver,
    owner: input.owner,
    deployBlock: input.deployBlock,
  };
}
