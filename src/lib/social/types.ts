export type Address = `0x${string}`;
export type Side = "yes" | "no" | "up" | "down";
export type CallStatus = "open" | "won" | "lost" | "void";
export type NotificationKind = "follow" | "tail" | "move" | "reply" | "call";

export type Profile = {
  address: Address;
  handle: string;
  bio: string;
  x?: string;
  followers: number;
  following: number;
  joined: number;
};

export type Call = {
  id: string;
  marketId: string;
  author: Address;
  outcome: number;
  side: Side;
  /** Side price from 0 to 1. */
  entryPrice: number;
  thesis: string;
  sizeUsd?: number;
  conviction: number;
  status: CallStatus;
  createdAt: number;
  updates: { at: number; text: string }[];
  tails: number;
  tailedUsd: number;
  likes: number;
  demo: boolean;
};

export type Comment = {
  id: string;
  marketId: string;
  author: Address;
  parentId?: string;
  body: string;
  createdAt: number;
  likes: number;
  holder: boolean;
};

export type TradeEvt = {
  id: string;
  marketId: string;
  address: Address;
  outcome: number;
  side: "buy" | "sell";
  usd: number;
  price: number;
  at: number;
};

export type Holder = {
  address: Address;
  outcome: number;
  shares: number;
  usd: number;
};

export type Notification = {
  id: string;
  kind: NotificationKind;
  text: string;
  href: string;
  at: number;
  read: boolean;
};

export type CallerStats = {
  n: number;
  wins: number;
  resolved: number;
  winRate: number;
  roi: number;
  avgEdgeC: number;
  streak: number;
  score: number | null;
};

export type LeaderRow = {
  address: Address;
  handle: string;
  score: number | null;
  winRate: number;
  roi: number;
  pnl: number;
  volume: number;
  calls: number;
};

export type ScoreCall = {
  status: CallStatus;
  entry: number;
  mark: number;
};

export const DEMO_YOU: Address = "0x0000000000000000000000000000000000000de0";
export const CALL_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const THESIS_MAX = 280;
export const COMMENT_MAX = 500;
