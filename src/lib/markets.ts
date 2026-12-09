export type Tone = "up" | "info" | "down" | "series";

export type Outcome = {
  id: string;
  name: string;
  price: number;
  tone: Tone;
  history: number[];
  /** Onchain share balance for the connected wallet, in quote units. */
  shares?: bigint;
};

export type Market = {
  id: string;
  title: string;
  category: string;
  tag: string;
  volume: number;
  closes: string;
  image: string;
  iconMono?: boolean;
  live?: boolean;
  hot?: boolean;
  kind: "event" | "perp";
  outcomes: Outcome[];
  blurb: string;
  perp?: { symbol: string; price: number; change: number; history: number[] };
  onchainId?: number;
  feeBps?: number;
  settled?: boolean;
  voided?: boolean;
  winner?: number;
  /** Unix seconds. Buys and sells stop at this time. */
  endsAt?: number;
  resolutionSource?: string;
  /** Set when this market mirrors a Hyperliquid HIP-4 outcome. */
  hip4?: {
    hlOutcome: number;
    kind: "recurring-priceBinary" | "binaryPrice" | "priceTouch";
    appUrl: string | null;
    apiCite: string;
  };
  layout?: "binary" | "multi" | "sports" | "updown";
  spot?: number;
  target?: number;
  windowMin?: number;
};

export const CATEGORIES: { slug: string; label: string }[] = [
  { slug: "trending", label: "Trending" },
  { slug: "live", label: "Live" },
  { slug: "elections", label: "Elections" },
  { slug: "politics", label: "Politics" },
  { slug: "sports", label: "Sports" },
  { slug: "culture", label: "Culture" },
  { slug: "macro", label: "Macro" },
  { slug: "crypto", label: "Crypto" },
  { slug: "elysium", label: "Elysium" },
  { slug: "commodities", label: "Commodities" },
  { slug: "climate", label: "Climate" },
  { slug: "economics", label: "Economy" },
  { slug: "mentions", label: "Mentions" },
  { slug: "finance", label: "Finance" },
  { slug: "tech", label: "Tech" },
];

export const markets: Market[] = [];

export function getMarket(id: string) {
  return markets.find((m) => m.id === id);
}

export function byCategory(slug: string) {
  if (slug === "trending") return markets.filter((m) => m.hot);
  if (slug === "live") return markets.filter((m) => m.live);
  return markets.filter((m) => m.category === slug);
}

export function liveCount() {
  return markets.filter((m) => m.live).length;
}

export function searchMarkets(q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return markets
    .filter((m) => {
      const blob = [m.title, m.tag, m.category, m.perp?.symbol, ...m.outcomes.map((o) => o.name)]
        .join(" ")
        .toLowerCase();
      return blob.includes(s);
    })
    .slice(0, 8);
}

export function money(n: number, digits = 0) {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export function compactUsd(n: number) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [div, suffix] of units) {
    if (abs >= div) {
      const scaled = abs / div;
      const digits = scaled >= 100 ? 0 : 1;
      const text = scaled.toFixed(digits).replace(/\.0$/, "");
      return `${sign}$${text}${suffix}`;
    }
  }
  return `${sign}$${Math.round(abs)}`;
}

export function multiple(price: number) {
  if (price <= 0) return "—";
  return `${(100 / price).toFixed(2)}x`;
}

export function categoryLabel(slug: string) {
  return CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;
}

export type CardKind = "perp" | "updown" | "h2h" | "three" | "binary" | "rows";

export function cardKind(m: Market): CardKind {
  if (m.kind === "perp") return "perp";
  const names = m.outcomes.map((o) => o.name);
  if (names.length === 2 && names.every((n) => n === "Up" || n === "Down" || n === "Up" || n === "Down")) {
    return "updown";
  }
  if (m.category === "sports" && names.length === 3) return "three";
  if (m.category === "sports" && names.length === 2) return "h2h";
  if (names.length === 2 && names.every((n) => n === "Yes" || n === "No")) return "binary";
  return "rows";
}
