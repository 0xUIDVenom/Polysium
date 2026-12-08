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
  resolutionSource?: string;
};

export const CATEGORIES: { slug: string; label: string }[] = [
  { slug: "trending", label: "Trending" },
  { slug: "live", label: "Live" },
  { slug: "elections", label: "Elections" },
  { slug: "politics", label: "Politics" },
  { slug: "sports", label: "Sports" },
  { slug: "culture", label: "Culture" },
  { slug: "crypto", label: "Crypto" },
  { slug: "commodities", label: "Commodities" },
  { slug: "climate", label: "Climate" },
  { slug: "economics", label: "Economy" },
  { slug: "mentions", label: "Mentions" },
  { slug: "finance", label: "Finance" },
  { slug: "tech", label: "Tech" },
];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function walk(seed: number, end: number, n = 32, swing = 6, lo = 2, hi = 98) {
  const r = rng(seed);
  let x = Math.min(hi, Math.max(lo, end + (r() - 0.5) * swing * 2));
  const out: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    x = Math.min(hi, Math.max(lo, x + (r() - 0.48) * swing));
    out.push(Math.round(x * 10) / 10);
  }
  out.push(end);
  return out;
}

function dollars(seed: number, end: number, n = 32, swing = 0.12) {
  const r = rng(seed);
  let x = end * (1 + (r() - 0.5) * swing);
  const out: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    x += end * (r() - 0.48) * (swing / 5);
    x = Math.min(end * (1 + swing), Math.max(end * (1 - swing), x));
    out.push(Math.round(x * 100) / 100);
  }
  out.push(end);
  return out;
}

function oc(
  id: string,
  name: string,
  price: number,
  tone: Tone,
  seed: number,
): Outcome {
  return { id, name, price, tone, history: walk(seed, price, 32, 7) };
}

export const markets: Market[] = [
  {
    id: "nvda-perp",
    title: "NVDA reference print",
    category: "finance",
    tag: "Stock perps",
    volume: 105012855,
    closes: "24h",
    image: "/art/chip.jpg",
    hot: true,
    kind: "perp",
    blurb: "Cash-settled paper perp on the NVDA reference print. No borrow, no share delivery — just the path of the print.",
    outcomes: [],
    perp: { symbol: "NVDA", price: 165.15, change: 28.25, history: dollars(11, 165.15, 32, 0.04) },
  },
  {
    id: "aether-perp",
    title: "Aether reference print",
    category: "tech",
    tag: "Stock perps",
    volume: 17116257,
    closes: "24h",
    image: "/art/coin.jpg",
    hot: true,
    kind: "perp",
    blurb: "Paper perp on Aether, a private AI lab marked off its latest tender. Settles to the internal reference, not a listed share.",
    outcomes: [],
    perp: { symbol: "AETH", price: 90.32, change: -0.02, history: dollars(19, 90.32, 32, 0.03) },
  },
  {
    id: "chip-license",
    title: "Will advanced chip exports face a new license pause this quarter?",
    category: "tech",
    tag: "Policy",
    volume: 8422104,
    closes: "Mar 31",
    image: "/art/briefing.jpg",
    hot: true,
    kind: "event",
    blurb: "Resolves Yes if a major exporter of leading-edge accelerators announces a fresh licensing freeze before the quarter ends.",
    outcomes: [
      oc("chip-yes", "Yes", 63, "up", 21),
      oc("chip-no", "No", 37, "info", 22),
    ],
  },
  {
    id: "coverage-bill",
    title: "Will a national coverage bill clear committee this year?",
    category: "politics",
    tag: "Congress",
    volume: 3866,
    closes: "Dec 31",
    image: "/art/speaker.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes if a single bill expanding baseline medical coverage is voted out of the relevant committee before year end.",
    outcomes: [
      oc("cov-2030", "Before Jul 1", 11, "up", 31),
      oc("cov-2029", "Before year end", 8, "info", 32),
    ],
  },
  {
    id: "fed-march",
    title: "Fed decision in March?",
    category: "economics",
    tag: "Rates",
    volume: 25015628,
    closes: "Mar 18",
    image: "/art/flags.jpg",
    hot: true,
    kind: "event",
    blurb: "Mutually exclusive contracts on the next scheduled rate decision. The leading print is the market's implied path, not a forecast from the committee.",
    outcomes: [
      oc("fed-hold", "Hold", 81, "up", 41),
      oc("fed-25", "Cut 25bps", 14, "info", 42),
      oc("fed-50", "Cut 50bps", 3, "series", 43),
      oc("fed-hike", "Hike", 2, "down", 44),
    ],
  },
  {
    id: "lumen-downloads",
    title: "Lumen Code downloads in May?",
    category: "tech",
    tag: "Apps",
    volume: 36634,
    closes: "Jun 2",
    image: "/art/suits.jpg",
    kind: "event",
    blurb: "Weekly public download rank for the Lumen Code editor. Each strike is its own contract.",
    outcomes: [
      oc("lum-2m", "Above 2.0M", 12, "up", 51),
      oc("lum-15", "Above 1.5M", 8, "info", 52),
    ],
  },
  {
    id: "funding-gap",
    title: "How long will the next funding gap last?",
    category: "politics",
    tag: "Congress",
    volume: 16763344,
    closes: "Ongoing",
    image: "/art/capitol.jpg",
    hot: true,
    kind: "event",
    blurb: "Counts calendar days from a lapse in appropriations to a signed continuing resolution or full bill.",
    outcomes: [
      oc("gap-3", "At least 3 days", 45, "up", 61),
      oc("gap-10", "At least 10 days", 22, "info", 62),
      oc("gap-30", "At least 30 days", 9, "down", 63),
    ],
  },
  {
    id: "press-desk",
    title: "Who briefs the press room next month?",
    category: "politics",
    tag: "Desk",
    volume: 15581889,
    closes: "Apr 1",
    image: "/art/handshake.jpg",
    kind: "event",
    blurb: "Resolves to the person who takes the majority of weekday briefings. Deputies count if they hold the podium for the month.",
    outcomes: [
      oc("br-ada", "Ada Ferenc", 17, "up", 71),
      oc("br-scott", "Scott Ibarra", 9, "info", 72),
      oc("br-mina", "Mina Cho", 6, "series", 73),
    ],
  },
  {
    id: "cabinet-turn",
    title: "Which post turns over before July?",
    category: "politics",
    tag: "Cabinet",
    volume: 4288110,
    closes: "Jul 1",
    image: "/art/capitol.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes on a post if the Senate-confirmed lead leaves the job, resigns, or is formally replaced before July 1.",
    outcomes: [
      oc("cab-trade", "Trade", 57, "up", 81),
      oc("cab-energy", "Energy", 37, "info", 82),
      oc("cab-ag", "Agriculture", 14, "series", 83),
    ],
  },
  {
    id: "munich-madrid",
    title: "Munich vs Madrid — who advances?",
    category: "sports",
    tag: "Soccer",
    volume: 686671,
    closes: "Tonight",
    image: "/art/soccer.jpg",
    live: true,
    hot: true,
    kind: "event",
    blurb: "Two-way on which club is through after extra time and penalties if needed. The other listed prices are the complement.",
    outcomes: [
      oc("mun", "Munich", 61, "up", 91),
      oc("mad", "Madrid", 39, "info", 92),
    ],
  },
  {
    id: "chicago-tampa",
    title: "Chicago vs Tampa Bay",
    category: "sports",
    tag: "Baseball",
    volume: 2468413,
    closes: "Live",
    image: "/art/baseball.jpg",
    live: true,
    hot: true,
    kind: "event",
    blurb: "Moneyline for the game in progress. Resolves to the club credited with the win on the official card.",
    outcomes: [
      oc("chi", "Chicago", 23, "info", 101),
      oc("tb", "Tampa Bay", 77, "up", 102),
    ],
  },
  {
    id: "harbor-north",
    title: "Harbor vs Northshore — set winner",
    category: "sports",
    tag: "Tennis",
    volume: 1158466,
    closes: "Live",
    image: "/art/stadium.jpg",
    live: true,
    kind: "event",
    blurb: "Who takes the current set. Retires and walkovers resolve to the player who continues.",
    outcomes: [
      oc("harbor", "Harbor", 88, "up", 111),
      oc("north", "Northshore", 12, "down", 112),
    ],
  },
  {
    id: "spring-score",
    title: "Will the spring tentpole clear a 90 critic score?",
    category: "culture",
    tag: "Film",
    volume: 412330,
    closes: "Opening Fri",
    image: "/art/film.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes if the aggregated critic score printed the Monday after opening is 90 or higher.",
    outcomes: [
      oc("film-yes", "Yes", 34, "up", 121),
      oc("film-no", "No", 66, "info", 122),
    ],
  },
  {
    id: "series-body",
    title: "Will 'The Body' season 1 hold above 95?",
    category: "culture",
    tag: "Series",
    volume: 188420,
    closes: "This week",
    image: "/art/film.jpg",
    kind: "event",
    blurb: "Audience score on the leading public tracker, read at Sunday 23:59 ET.",
    outcomes: [oc("body-yes", "Yes", 91, "up", 131), oc("body-no", "No", 9, "down", 132)],
  },
  {
    id: "chart-hold",
    title: "Does this week's #1 song hold next week?",
    category: "culture",
    tag: "Charts",
    volume: 95210,
    closes: "Tue",
    image: "/art/film.jpg",
    kind: "event",
    blurb: "Yes if the same recording is ranked first on the following weekly chart.",
    outcomes: [oc("hold-yes", "Yes", 58, "up", 141), oc("hold-no", "No", 42, "info", 142)],
  },
  {
    id: "brent-90",
    title: "Brent crude above $90 this month?",
    category: "commodities",
    tag: "Energy",
    volume: 6402210,
    closes: "Month end",
    image: "/art/oil.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes if the front-month Brent settlement prints at or above 90 on any weekday this month.",
    outcomes: [oc("br-yes", "Yes", 41, "up", 151), oc("br-no", "No", 59, "info", 152)],
  },
  {
    id: "gas-month",
    title: "US average gas price this month?",
    category: "commodities",
    tag: "Retail",
    volume: 880144,
    closes: "Month end",
    image: "/art/oil.jpg",
    kind: "event",
    blurb: "National regular-grade average. Strikes resolve off the last weekly print of the month.",
    outcomes: [
      oc("gas-34", "Above $3.40", 62, "up", 161),
      oc("gas-36", "Above $3.60", 28, "info", 162),
    ],
  },
  {
    id: "btc-150",
    title: "Bitcoin above $150k by July?",
    category: "crypto",
    tag: "BTC",
    volume: 22190440,
    closes: "Jul 1",
    image: "/art/coin.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes if a printed spot composite trades at or above 150,000 before July 1, 00:00 UTC.",
    outcomes: [oc("btc-yes", "Yes", 27, "up", 171), oc("btc-no", "No", 73, "info", 172)],
  },
  {
    id: "eth-8k",
    title: "Ether above $8,000 this quarter?",
    category: "crypto",
    tag: "ETH",
    volume: 6401120,
    closes: "Quarter end",
    image: "/art/coin.jpg",
    kind: "event",
    blurb: "Spot composite, any print. Wicks count.",
    outcomes: [oc("eth-yes", "Yes", 18, "up", 181), oc("eth-no", "No", 82, "info", 182)],
  },
  {
    id: "gulf-storm",
    title: "Major hurricane landfall on the Gulf coast this season?",
    category: "climate",
    tag: "Tropics",
    volume: 2100444,
    closes: "Nov 30",
    image: "/art/storm.jpg",
    kind: "event",
    blurb: "Yes if a category 3 or stronger storm makes a Gulf coastline landfall before the season closes.",
    outcomes: [oc("storm-yes", "Yes", 36, "up", 191), oc("storm-no", "No", 64, "info", 192)],
  },
  {
    id: "cpi-3",
    title: "Next CPI print above 3%?",
    category: "economics",
    tag: "Inflation",
    volume: 11748247,
    closes: "Release day",
    image: "/art/capitol.jpg",
    hot: true,
    kind: "event",
    blurb: "Headline year-over-year CPI, first official print. Revisions after the fact do not count.",
    outcomes: [oc("cpi-yes", "Yes", 22, "down", 201), oc("cpi-no", "No", 78, "up", 202)],
  },
  {
    id: "house-control",
    title: "Who holds the House after the midterms?",
    category: "elections",
    tag: "Congress",
    volume: 3307226890,
    closes: "Nov",
    image: "/art/capitol.jpg",
    hot: true,
    kind: "event",
    blurb: "Resolves to the party caucus with a majority of seated members when the new Congress gavels in.",
    outcomes: [
      oc("house-d", "Democrats", 54, "info", 211),
      oc("house-r", "Republicans", 46, "up", 212),
    ],
  },
  {
    id: "primary-field",
    title: "Who leads the open primary field in June?",
    category: "elections",
    tag: "Primary",
    volume: 54085451,
    closes: "Jun 30",
    image: "/art/capitol.jpg",
    kind: "event",
    blurb: "Leading name in the average of three public national polls taken in the last two weeks of June.",
    outcomes: [
      oc("pf-lena", "Lena Voss", 29, "up", 221),
      oc("pf-omar", "Omar Shah", 21, "info", 222),
      oc("pf-ruth", "Ruth Keller", 14, "series", 223),
      oc("pf-field", "Field", 36, "down", 224),
    ],
  },
  {
    id: "mentions-recession",
    title: "Will 'recession' be said at the next economic briefing?",
    category: "mentions",
    tag: "Briefing",
    volume: 640220,
    closes: "Next briefing",
    image: "/art/capitol.jpg",
    kind: "event",
    blurb: "Official transcript only. Headlines and paraphrases do not count. Plural and possessive forms count.",
    outcomes: [oc("rec-yes", "Yes", 48, "up", 231), oc("rec-no", "No", 52, "info", 232)],
  },
  {
    id: "mentions-ai",
    title: "How many times is 'AI' said in the keynote?",
    category: "mentions",
    tag: "Keynote",
    volume: 220118,
    closes: "Keynote night",
    image: "/art/coin.jpg",
    kind: "event",
    blurb: "Counts the spoken keynote, not slides. 'A.I.' and 'artificial intelligence' each count as one.",
    outcomes: [
      oc("ai-20", "At least 20", 71, "up", 241),
      oc("ai-40", "At least 40", 33, "info", 242),
    ],
  },
  {
    id: "launches",
    title: "How many orbital launches in June?",
    category: "tech",
    tag: "Space",
    volume: 990214,
    closes: "Jun 30",
    image: "/art/rocket.jpg",
    kind: "event",
    blurb: "Attempts that reach the pad count only if they lift off. Scrubs before ignition do not.",
    outcomes: [
      oc("orb-8", "At least 8", 64, "up", 251),
      oc("orb-12", "At least 12", 29, "info", 252),
    ],
  },
  {
    id: "heat-record",
    title: "Will the city post a June heat record?",
    category: "climate",
    tag: "Weather",
    volume: 188332,
    closes: "Jun 30",
    image: "/art/storm.jpg",
    live: true,
    kind: "event",
    blurb: "Official downtown station. Ties count as Yes.",
    outcomes: [oc("heat-yes", "Yes", 19, "down", 261), oc("heat-no", "No", 81, "up", 262)],
  },
  {
    id: "fusion-dates",
    title: "Fusion of Orbit and Northline announced by…?",
    category: "tech",
    tag: "Tech",
    volume: 2492260,
    closes: "Dec 31, 2027",
    image: "/art/rocket.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes if a merger or acquisition between Orbit and Northline is announced before the date.",
    outcomes: [
      oc("fus-dec27", "Dec 31, 2027", 49, "series", 301),
      oc("fus-jun27", "Jun 30, 2027", 25, "info", 302),
      oc("fus-jan27", "Jan 31, 2027", 10, "up", 303),
    ],
  },
  {
    id: "btc-window",
    title: "Bitcoin up or down — 5 min",
    category: "crypto",
    tag: "BTC",
    volume: 18440000,
    closes: "Window open",
    image: "/art/coin.jpg",
    live: true,
    hot: true,
    kind: "event",
    blurb: "Up if the reference print finishes above the window open. Otherwise Down.",
    outcomes: [oc("btc-up", "Up", 50, "up", 311), oc("btc-dn", "Down", 50, "down", 312)],
  },
  {
    id: "desk-exit",
    title: "Lumen founder leaves the CEO seat before…",
    category: "tech",
    tag: "Desk",
    volume: 5100000,
    closes: "Dec 31, 2027",
    image: "/art/speaker.jpg",
    hot: true,
    kind: "event",
    blurb: "Yes if the Lumen founder is no longer chief executive on the date named.",
    outcomes: [
      oc("exit-dec", "Dec 31, 2027", 46, "series", 321),
      oc("exit-jun", "Jun 30, 2027", 37, "info", 322),
    ],
  },
  {
    id: "rook-major",
    title: "Rook Junior vs Prestige",
    category: "sports",
    tag: "CS",
    volume: 314000,
    closes: "13:15",
    image: "/art/stadium.jpg",
    live: true,
    kind: "event",
    blurb: "Winner of the current map. A no-show forfeits.",
    outcomes: [oc("rook", "Rook Junior", 47, "info", 331), oc("prest", "Prestige", 54, "up", 332)],
  },
  {
    id: "harbor-league",
    title: "Harbor FC vs Northshore",
    category: "sports",
    tag: "Soccer",
    volume: 493000,
    closes: "21:00",
    image: "/art/soccer.jpg",
    hot: true,
    kind: "event",
    blurb: "Full time, including stoppage. The draw is its own contract.",
    outcomes: [
      oc("hfc", "Harbor FC", 27, "up", 341),
      oc("draw", "Draw", 24, "series", 342),
      oc("nsh", "Northshore", 49, "info", 343),
    ],
  },
  {
    id: "btc-perp",
    title: "Bitcoin",
    category: "crypto",
    tag: "Perps",
    volume: 88000000,
    closes: "24h",
    image: "/art/coin.jpg",
    hot: true,
    kind: "perp",
    blurb: "Binary on whether the bitcoin reference finishes the day higher. Fully collateralized. No leverage.",
    outcomes: [],
    perp: { symbol: "BTC", price: 47637, change: 2.2, history: dollars(19, 47637, 32, 0.04) },
  },
  {
    id: "eth-perp",
    title: "Ether",
    category: "crypto",
    tag: "Perps",
    volume: 24000000,
    closes: "24h",
    image: "/art/coin.jpg",
    kind: "perp",
    blurb: "Binary on whether the ether reference finishes the day higher. No leverage.",
    outcomes: [],
    perp: { symbol: "ETH", price: 1445.8, change: -0.77, history: dollars(23, 1445.8, 32, 0.05) },
  },
  {
    id: "lumen-perp",
    title: "Lumen",
    category: "tech",
    tag: "Perps",
    volume: 6400000,
    closes: "24h",
    image: "/art/chip.jpg",
    kind: "perp",
    blurb: "Binary on whether the Lumen reference print finishes the day higher.",
    outcomes: [],
    perp: { symbol: "LMN", price: 1172.3, change: 1.11, history: dollars(29, 1172.3, 32, 0.04) },
  },
];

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
