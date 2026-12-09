/** Thresholds from quant/TIERS.md §3a. Both TVL and volume must clear the line. Amounts are 6-decimal quote units. The owner still creates each market. */
export type TierRule = "both";

export type Tier = {
  id: number;
  name: string;
  filters: string[];
  tvl: bigint;
  volume: bigint;
  rule: TierRule;
  /** T0 is open. Later tiers stay closed until the owner sets this after confirming the totals. */
  live: boolean;
};

export const TIERS: Tier[] = [
  { id: 0, name: "HYPE", filters: ["hype"], tvl: 0n, volume: 0n, rule: "both", live: true },
  { id: 1, name: "Crypto", filters: ["crypto"], tvl: 3_500_000_000n, volume: 5_000_000_000n, rule: "both", live: false },
  { id: 2, name: "Sports", filters: ["sports"], tvl: 10_000_000_000n, volume: 25_000_000_000n, rule: "both", live: false },
];

export function isHypeMarket(market: { id: string; title: string; tag: string }) {
  return market.tag === "HYPE" || market.id.toLowerCase().includes("hype") || /\bHYPE\b/.test(market.title);
}

export function isKntqMarket(market: { id: string; title: string; tag: string; category?: string }) {
  return market.tag === "KNTQ" || market.category === "elysium" || market.id.toLowerCase().includes("kntq") || /\bKNTQ\b/.test(market.title);
}

export function tierForSlug(slug: string): Tier | null {
  if (slug === "hype") return TIERS[0] ?? null;
  return TIERS.find((tier) => tier.filters.includes(slug)) ?? null;
}

export function categoryOpen(slug: string) {
  const tier = tierForSlug(slug);
  return Boolean(tier?.live);
}
