import { demoMode } from "@/lib/demo";
import { demoSocialSeed, profileBy, type DemoSocialSeed } from "@/lib/social/demo-seed";
import { callerStats } from "@/lib/social/score";
import {
  CALL_COOLDOWN_MS,
  COMMENT_MAX,
  DEMO_YOU,
  THESIS_MAX,
  type Address,
  type Call,
  type Comment,
  type Holder,
  type LeaderRow,
  type Notification,
  type Profile,
  type TradeEvt,
} from "@/lib/social/types";

const KEY = "polysium.demo.social.v1";

type Overlay = {
  calls: Call[];
  comments: Comment[];
  follows: Address[];
  likes: string[];
  read: string[];
  tails: Record<string, number>;
  tailedUsd: Record<string, number>;
  bio?: string;
  handle?: string;
  referrals: number;
};

const emptyOverlay = (): Overlay => ({
  calls: [],
  comments: [],
  follows: [],
  likes: [],
  read: [],
  tails: {},
  tailedUsd: {},
  referrals: 4,
});

function readOverlay(): Overlay {
  if (typeof window === "undefined") return emptyOverlay();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return emptyOverlay();
    return { ...emptyOverlay(), ...JSON.parse(raw) };
  } catch {
    return emptyOverlay();
  }
}

function writeOverlay(next: Overlay) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(next));
}

export type SocialSource = {
  listCalls: (marketId?: string) => Call[];
  postCall: (input: { marketId: string; outcome: number; side: Call["side"]; entryPrice: number; thesis: string; sizeUsd?: number }) => { call?: Call; error?: string; retryAt?: number };
  tail: (callId: string, usd: number) => void;
  listComments: (marketId: string) => Comment[];
  postComment: (input: { marketId: string; body: string; parentId?: string; holder: boolean }) => { comment?: Comment; error?: string };
  like: (id: string) => void;
  follow: (address: Address) => void;
  unfollow: (address: Address) => void;
  isFollowing: (address: Address) => boolean;
  profile: (key: string) => Profile | undefined;
  saveProfile: (patch: { handle?: string; bio?: string }) => { error?: string };
  holders: (marketId: string) => Holder[];
  activity: (marketId?: string) => TradeEvt[];
  feed: (mode: "following" | "global") => Call[];
  leaderboard: () => LeaderRow[];
  callerBoard: () => LeaderRow[];
  notifications: () => Notification[];
  markRead: () => void;
  you: () => Profile;
  referrals: () => number;
};

function demoSource(): SocialSource {
  const seed = (): DemoSocialSeed => demoSocialSeed();
  const calls = () => {
    const overlay = readOverlay();
    return [...overlay.calls, ...seed().calls].map((call) => ({
      ...call,
      tails: call.tails + (overlay.tails[call.id] ?? 0),
      tailedUsd: call.tailedUsd + (overlay.tailedUsd[call.id] ?? 0),
      likes: call.likes + (overlay.likes.includes(call.id) ? 1 : 0),
    }));
  };
  return {
    listCalls: (marketId) => calls().filter((call) => !marketId || call.marketId === marketId).sort((a, b) => b.createdAt - a.createdAt),
    postCall: (input) => {
      const thesis = input.thesis.trim();
      if (!thesis) return { error: "Write a thesis." };
      if (thesis.length > THESIS_MAX) return { error: "TOO_LONG" };
      const mine = calls().filter((call) => call.author === DEMO_YOU);
      const latest = mine[0];
      if (latest && Date.now() - latest.createdAt < CALL_COOLDOWN_MS) {
        return { error: "RATE_LIMITED", retryAt: latest.createdAt + CALL_COOLDOWN_MS };
      }
      if (mine.some((call) => call.marketId === input.marketId && call.status === "open")) {
        return { error: "You already have an open call on this market." };
      }
      const call: Call = {
        id: `call-you-${Date.now()}`,
        marketId: input.marketId,
        author: DEMO_YOU,
        outcome: input.outcome,
        side: input.side,
        entryPrice: input.entryPrice,
        thesis,
        sizeUsd: input.sizeUsd,
        conviction: Math.max(1, Math.round((input.sizeUsd ?? 25) / 25)),
        status: "open",
        createdAt: Date.now(),
        updates: [],
        tails: 0,
        tailedUsd: 0,
        likes: 0,
        demo: true,
      };
      const overlay = readOverlay();
      overlay.calls = [call, ...overlay.calls];
      writeOverlay(overlay);
      return { call };
    },
    tail: (callId, usd) => {
      const overlay = readOverlay();
      overlay.tails[callId] = (overlay.tails[callId] ?? 0) + 1;
      overlay.tailedUsd[callId] = (overlay.tailedUsd[callId] ?? 0) + usd;
      writeOverlay(overlay);
    },
    listComments: (marketId) => {
      const overlay = readOverlay();
      return [...overlay.comments, ...seed().comments]
        .filter((comment) => comment.marketId === marketId)
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    postComment: (input) => {
      const body = input.body.trim();
      if (!body) return { error: "Write a comment." };
      if (body.length > COMMENT_MAX) return { error: "TOO_LONG" };
      const comment: Comment = {
        id: `cmt-you-${Date.now()}`,
        marketId: input.marketId,
        author: DEMO_YOU,
        parentId: input.parentId,
        body,
        createdAt: Date.now(),
        likes: 0,
        holder: input.holder,
      };
      const overlay = readOverlay();
      overlay.comments = [comment, ...overlay.comments];
      writeOverlay(overlay);
      return { comment };
    },
    like: (id) => {
      const overlay = readOverlay();
      overlay.likes = overlay.likes.includes(id) ? overlay.likes.filter((item) => item !== id) : [...overlay.likes, id];
      writeOverlay(overlay);
    },
    follow: (address) => {
      const overlay = readOverlay();
      if (!overlay.follows.includes(address)) overlay.follows.push(address);
      writeOverlay(overlay);
    },
    unfollow: (address) => {
      const overlay = readOverlay();
      overlay.follows = overlay.follows.filter((item) => item !== address);
      writeOverlay(overlay);
    },
    isFollowing: (address) => readOverlay().follows.includes(address),
    profile: (key) => {
      const found = profileBy(seed(), key);
      if (!found) return undefined;
      if (found.address !== DEMO_YOU) return found;
      const overlay = readOverlay();
      return { ...found, handle: overlay.handle || found.handle, bio: overlay.bio ?? found.bio, following: overlay.follows.length || found.following };
    },
    saveProfile: (patch) => {
      if (patch.handle && !/^[a-z0-9_]{3,20}$/.test(patch.handle)) return { error: "Handle is 3–20 letters, numbers, or underscores." };
      if ((patch.bio ?? "").length > 160) return { error: "Bio is 160 characters max." };
      const overlay = readOverlay();
      if (patch.handle) overlay.handle = patch.handle;
      if (patch.bio != null) overlay.bio = patch.bio;
      writeOverlay(overlay);
      return {};
    },
    holders: (marketId) => {
      const map = new Map<string, Holder>();
      for (const trade of seed().trades.filter((trade) => trade.marketId === marketId && trade.side === "buy")) {
        const key = `${trade.address}:${trade.outcome}`;
        const prev = map.get(key);
        map.set(key, {
          address: trade.address,
          outcome: trade.outcome,
          shares: (prev?.shares ?? 0) + trade.usd / Math.max(0.01, trade.price),
          usd: (prev?.usd ?? 0) + trade.usd,
        });
      }
      return [...map.values()].sort((a, b) => b.usd - a.usd).slice(0, 20);
    },
    activity: (marketId) => seed().trades.filter((trade) => !marketId || trade.marketId === marketId).slice(0, 40),
    feed: (mode) => {
      const overlay = readOverlay();
      const list = calls();
      if (mode === "global") return list;
      const followed = new Set(overlay.follows);
      return list.filter((call) => followed.has(call.author));
    },
    leaderboard: () => rank("pnl"),
    callerBoard: () => rank("score"),
    notifications: () => {
      const read = new Set(readOverlay().read);
      return seed().notifications.map((item) => ({ ...item, read: item.read || read.has(item.id) }));
    },
    markRead: () => {
      const overlay = readOverlay();
      overlay.read = seed().notifications.map((item) => item.id);
      writeOverlay(overlay);
    },
    you: () => {
      const found = profileBy(seed(), DEMO_YOU) ?? seed().you;
      const overlay = readOverlay();
      return { ...found, handle: overlay.handle || found.handle, bio: overlay.bio ?? found.bio, following: overlay.follows.length || found.following };
    },
    referrals: () => readOverlay().referrals,
  };

  function rank(kind: "pnl" | "score"): LeaderRow[] {
    const grouped = new Map<Address, Call[]>();
    for (const call of calls()) {
      const list = grouped.get(call.author) ?? [];
      list.push(call);
      grouped.set(call.author, list);
    }
    return [...grouped.entries()].map(([address, list]) => {
      const profile = profileBy(seed(), address);
      const stats = callerStats(list.map((call) => ({ status: call.status, entry: call.entryPrice, mark: call.entryPrice })));
      const pnl = list.reduce((sum, call) => sum + (call.status === "won" ? (call.sizeUsd ?? 0) * 0.4 : call.status === "lost" ? -(call.sizeUsd ?? 0) : 0), 0);
      return {
        address,
        handle: profile?.handle ?? address.slice(0, 6),
        score: stats.score,
        winRate: stats.winRate,
        roi: stats.roi,
        pnl,
        volume: list.reduce((sum, call) => sum + (call.sizeUsd ?? 0), 0),
        calls: list.length,
      };
    }).sort((a, b) => (kind === "score" ? (b.score ?? -1) - (a.score ?? -1) : b.pnl - a.pnl));
  }
}

const empty = (): SocialSource => ({
  listCalls: () => [],
  postCall: () => ({ error: "NOT_SIGNED_IN" }),
  tail: () => undefined,
  listComments: () => [],
  postComment: () => ({ error: "NOT_SIGNED_IN" }),
  like: () => undefined,
  follow: () => undefined,
  unfollow: () => undefined,
  isFollowing: () => false,
  profile: () => undefined,
  saveProfile: () => ({ error: "NOT_SIGNED_IN" }),
  holders: () => [],
  activity: () => [],
  feed: () => [],
  leaderboard: () => [],
  callerBoard: () => [],
  notifications: () => [],
  markRead: () => undefined,
  you: () => ({ address: DEMO_YOU, handle: "you", bio: "", followers: 0, following: 0, joined: Date.now() }),
  referrals: () => 0,
});

export function socialSource(): SocialSource {
  if (demoMode) return demoSource();
  if ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SOCIAL_API === "true") return empty();
  return empty();
}
