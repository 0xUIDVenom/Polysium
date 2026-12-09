import { buildDemoMarkets, priceHistory } from "@/lib/demo";
import { DEMO_YOU, type Address, type Call, type Comment, type Notification, type Profile, type TradeEvt } from "@/lib/social/types";

/** Present only in demo bundles. A non-demo build must not contain this string. */
export const DEMO_BUNDLE_MARKER = "polysium-demo-seed-marker-v1";

const HANDLES = [
  "vega", "thetaqueen", "hlwhale", "0xbrr", "kinetiqmaxi", "elysian", "oddsgoblin", "basisbro",
  "gammaray", "fadethecrowd", "nocoiner_nomore", "sigmaseer", "bayesbaddie", "macro_mo", "courtside",
  "pitchperfect", "ufcoracle", "chartcult", "onchainomar", "l2larry", "hypehoarder", "calibrated",
  "yeswizard", "nofade",
];

const THESES = [
  "The open is still cheap against the print I have marked.",
  "Size is small. The price is the tell, not the headline.",
  "I am long the side the book is leaning away from.",
  "This is a hold into the close, not a scalp.",
  "The other side is paying too much for a coin flip.",
  "I want the favorite only if it stays under 60¢.",
  "Five-minute window. I am in for the next print, then out.",
  "Sports book and the share price disagree. I take the share.",
];

function hash(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addr(n: number): Address {
  return `0x${(n + 1).toString(16).padStart(40, "0")}` as Address;
}

export type DemoSocialSeed = {
  profiles: Profile[];
  calls: Call[];
  comments: Comment[];
  trades: TradeEvt[];
  notifications: Notification[];
  you: Profile;
};

let cached: DemoSocialSeed | null = null;

export function demoSocialSeed(now = Date.now()): DemoSocialSeed {
  if (cached && Math.abs(cached.calls[0]?.createdAt ?? 0) > 0) return cached;
  const rand = mulberry32(hash("polysium-social-v1"));
  const markets = buildDemoMarkets(now);
  const profiles: Profile[] = HANDLES.map((handle, index) => ({
    address: addr(index + 3),
    handle,
    bio: `${handle} trades outcome markets on Elysium. Not financial advice.`,
    followers: 20 + Math.floor(rand() * 800),
    following: 5 + Math.floor(rand() * 120),
    joined: now - (20 + index) * 86400000,
  }));
  const you: Profile = {
    address: DEMO_YOU,
    handle: "demo-you",
    bio: "Your demo profile. Calls here never leave this browser.",
    followers: 4,
    following: 2,
    joined: now - 12 * 86400000,
  };
  const statuses: Call["status"][] = [
    ...Array.from({ length: 26 }, () => "open" as const),
    ...Array.from({ length: 9 }, () => "won" as const),
    ...Array.from({ length: 4 }, () => "lost" as const),
    "void",
  ];
  const calls: Call[] = statuses.map((status, index) => {
    const market = markets[index % markets.length]!;
    const outcome = rand() > 0.5 ? 0 : 1;
    const history = priceHistory(market.id, (market.outcomes[0]?.price ?? 50) / 100, 32);
    const past = history[Math.max(0, history.length - 6 - (index % 8))] ?? history[0] ?? 0.5;
    const yes = past > 1 ? past / 100 : past;
    const entry = outcome === 0 ? yes : 1 - yes;
    const side = market.layout === "updown" ? (outcome === 0 ? "up" : "down") : outcome === 0 ? "yes" : "no";
    const updates = index % 11 === 0 ? [{ at: now - 3600000, text: "Still holding. The price has not changed my read." }] : [];
    return {
      id: `call-${index}`,
      marketId: market.id,
      author: profiles[index % profiles.length]!.address,
      outcome,
      side,
      entryPrice: Math.round(entry * 1000) / 1000,
      thesis: THESES[index % THESES.length]!,
      sizeUsd: 10 + Math.floor(rand() * 90),
      conviction: 1 + (index % 3),
      status,
      createdAt: now - (index + 1) * 3600000,
      updates,
      tails: Math.floor(rand() * 41),
      tailedUsd: Math.floor(rand() * 4000),
      likes: Math.floor(rand() * 121),
      demo: true,
    };
  });
  const comments: Comment[] = Array.from({ length: 120 }, (_, index) => {
    const market = markets[index % markets.length]!;
    const parent = index % 5 === 0 && index > 4 ? `cmt-${index - 4}` : undefined;
    return {
      id: `cmt-${index}`,
      marketId: market.id,
      author: profiles[index % profiles.length]!.address,
      parentId: parent,
      body: index % 2 === 0 ? "Holding the side I bought. The price is the position." : "I am flat. Watching the next print.",
      createdAt: now - index * 900000,
      likes: Math.floor(rand() * 20),
      holder: index % 3 !== 0,
    };
  });
  const trades: TradeEvt[] = Array.from({ length: 300 }, (_, index) => {
    const market = markets[index % markets.length]!;
    return {
      id: `tr-${index}`,
      marketId: market.id,
      address: profiles[index % profiles.length]!.address,
      outcome: index % 2,
      side: index % 4 === 0 ? "sell" : "buy",
      usd: 5 + Math.floor(rand() * 200),
      price: 0.2 + rand() * 0.6,
      at: now - index * 480000,
    };
  });
  const notifications: Notification[] = [
    { id: "n1", kind: "call", text: "vega posted a call you follow", href: "/feed", at: now - 3600000, read: false },
    { id: "n2", kind: "tail", text: "Someone tailed your call", href: "/profile/demo-you", at: now - 7200000, read: false },
    { id: "n3", kind: "move", text: "A market you hold moved +12¢", href: "/", at: now - 10800000, read: false },
    { id: "n4", kind: "reply", text: "thetaqueen replied to you", href: "/feed", at: now - 86400000, read: true },
    { id: "n5", kind: "follow", text: "hlwhale followed you", href: "/profile/demo-you", at: now - 90000000, read: true },
    { id: "n6", kind: "call", text: "calibrated posted on a market you hold", href: "/feed", at: now - 100000000, read: true },
    { id: "n7", kind: "tail", text: "Two people tailed a call", href: "/leaderboard", at: now - 120000000, read: true },
    { id: "n8", kind: "move", text: "BTC 5-minute window is live", href: "/market/btc-up-5m", at: now - 140000000, read: true },
  ];
  cached = { profiles: [you, ...profiles], calls, comments, trades, notifications, you };
  return cached;
}

export function profileBy(seed: DemoSocialSeed, key: string): Profile | undefined {
  const needle = key.toLowerCase();
  return seed.profiles.find((profile) => profile.handle === needle || profile.address.toLowerCase() === needle);
}
