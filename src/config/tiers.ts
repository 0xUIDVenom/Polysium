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

export type LaunchMarket = { id: string; title: string; tag: string; category?: string };

/** Markets the home board lists for this launch: open HYPE, plus KNTQ once it is on the board. */
export function isLaunchListed(market: LaunchMarket) {
  if (isHypeMarket(market)) return categoryOpen("hype");
  if (isKntqMarket(market)) return true;
  return false;
}

export function plannedKntqCount(rows: { id: string; question?: string }[] | undefined) {
  return (rows ?? []).filter((row) => /kntq/i.test(row.id) || /\bKNTQ\b/.test(row.question ?? "")).length;
}

function countLaunch(markets: LaunchMarket[]) {
  let hype = 0;
  let kntq = 0;
  for (const market of markets) {
    if (!isLaunchListed(market)) continue;
    if (isKntqMarket(market) && !isHypeMarket(market)) kntq += 1;
    else hype += 1;
  }
  return { hype, kntq };
}

/** Count markets that are actually listed. Planned KNTQ rows do not count until they are listed. */
export function launchOpenNote(markets: LaunchMarket[], plannedKntq: number) {
  const { hype, kntq } = countLaunch(markets);
  const total = hype + kntq;
  if (total === 0) return "";
  const parts: string[] = [];
  if (hype) parts.push(`${hype} HYPE`);
  if (kntq) parts.push(`${kntq} KNTQ`);
  const noun = total === 1 ? "market" : "markets";
  const open = `${parts.join(" and ")} ${noun} open.`;
  if (plannedKntq > kntq) return `${open} KNTQ coming.`;
  return open;
}

/** Short label for the one-line phone tier bar. Desktop keeps launchOpenNote. */
export function launchOpenNoteMobile(markets: LaunchMarket[], _plannedKntq: number) {
  const { hype, kntq } = countLaunch(markets);
  if (hype + kntq === 0) return "";
  const parts: string[] = [];
  if (hype) parts.push(`${hype} HYPE`);
  if (kntq) parts.push(`${kntq} KNTQ`);
  return `${parts.join(" · ")} live`;
}

export function tierForSlug(slug: string): Tier | null {
  if (slug === "hype") return TIERS[0] ?? null;
  return TIERS.find((tier) => tier.filters.includes(slug)) ?? null;
}

export function categoryOpen(slug: string) {
  const tier = tierForSlug(slug);
  return Boolean(tier?.live);
}
