import type { Market, Outcome } from "@/lib/markets";
import catalog from "../data/launch-catalog.json" with { type: "json" };

export type LaunchMarket = {
  id: string;
  category: string;
  tag: string;
  question: string;
  close_utc: string;
  yes: number;
  volume: number;
  rules: string;
  source: string;
  layout?: "binary" | "multi" | "sports" | "updown";
  outcomes?: { name: string; price: number }[];
  spot?: number;
  target?: number;
  windowMin?: number;
  /** Local icon path under /icons. */
  icon?: string;
  /** Simple Icons are black; invert them on the dark cards. */
  iconMono?: boolean;
  /** Compliance note. Banned topics and private-life markets are not shown. */
  flag?: string | null;
};

export type DemoEnv = {
  demo?: string;
  chain?: string;
  exchange?: string;
};

export function resolveDemo(env: DemoEnv): boolean {
  if (String(env.chain ?? "").toLowerCase() === "mainnet") return false;
  if (String(env.demo ?? "").toLowerCase() !== "true") return false;
  const exchange = String(env.exchange ?? "").trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(exchange)) return false;
  return true;
}

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const demoMode = resolveDemo({
  demo: metaEnv.VITE_DEMO,
  chain: metaEnv.VITE_CHAIN,
  exchange: metaEnv.VITE_EXCHANGE_ADDRESS,
});

export const DEMO_CASH = 1_000;

function hash(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

function unit(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function priceHistory(seed: string, end: number, points = 32): number[] {
  const r = unit(hash(seed));
  let x = end;
  const back: number[] = [];
  for (let i = 0; i < points - 1; i++) {
    x = Math.min(97, Math.max(3, x + (r() - 0.5) * 5));
    back.push(Math.round(x * 10) / 10);
  }
  return [...back.reverse(), Math.round(end * 10) / 10];
}

function closes(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function isHiddenCatalogFlag(flag?: string | null): boolean {
  const text = (flag ?? "").toLowerCase();
  return text.includes("banned") || text.includes("private life") || text.includes("private-individual");
}

export function pickCatalogRows(full: LaunchMarket[] | undefined, launchRows: LaunchMarket[]): LaunchMarket[] {
  const rows = full && full.length > 0 ? full : launchRows;
  return rows.filter((row) => !isHiddenCatalogFlag(row.flag));
}

export function buildDemoMarkets(now = Date.now(), rows: LaunchMarket[] = catalog.markets as LaunchMarket[]): Market[] {
  return rows.map((row) => {
    const yes = Math.round(row.yes * 10) / 10;
    const no = Math.round((100 - yes) * 10) / 10;
    const end = Date.parse(row.close_utc);
    const layout = row.layout ?? "binary";
    const named = row.outcomes?.length
      ? row.outcomes
      : layout === "updown"
        ? [
            { name: "Up", price: yes },
            { name: "Down", price: no },
          ]
        : [
            { name: "Yes", price: yes },
            { name: "No", price: no },
          ];
    const outcomes: Outcome[] = named.map((outcome, index) => ({
      id: `${row.id}:${index}`,
      name: outcome.name,
      price: Math.round(outcome.price * 10) / 10,
      tone: index === 0 ? "up" : index === named.length - 1 ? "down" : "info",
      history: priceHistory(`${row.id}:${index}`, outcome.price),
    }));
    return {
      id: row.id,
      title: row.question,
      category: row.category,
      tag: row.tag,
      volume: row.volume,
      closes: closes(row.close_utc),
      image: row.icon ?? "",
      iconMono: row.iconMono,
      live: layout === "updown" || (end - now < 3 * 86400000 && end > now),
      hot: row.volume >= 1_500_000,
      kind: "event",
      layout,
      spot: row.spot,
      target: row.target,
      windowMin: row.windowMin,
      outcomes,
      blurb: row.rules,
      resolutionSource: row.source,
      feeBps: 0,
      settled: false,
      voided: false,
    };
  });
}
