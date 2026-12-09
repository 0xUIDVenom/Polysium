import { previewPathPrefix } from "@/lib/preview-path-prefix";

export type SocialMode = "memory" | "postgres" | "disabled";

export type LiveComment = {
  id: string;
  marketKey: string;
  author: `0x${string}`;
  parentId: string | null;
  body: string;
  createdAt: number;
  likes: number;
  liked: boolean;
  holder: boolean;
  holderSide: string | null;
  holderShares: string | null;
};

export type LiveCall = {
  id: string;
  marketKey: string;
  onchainId: number | null;
  author: `0x${string}`;
  outcome: number;
  side: "yes" | "no" | "up" | "down";
  entryPrice: number;
  odds: number | null;
  blockNumber: string | null;
  thesis: string;
  createdAt: number;
  verified: boolean;
  likes: number;
  mark: number | null;
  changePct: number | null;
  changeLabel: string | null;
  explorer: string;
};

export type TraderBadge = {
  positionLabel: string | null;
  pnl: number | null;
  pnlLabel: string | null;
  allTime: number | null;
  allTimeLabel: string | null;
  winRate: number | null;
  winRateLabel: string | null;
  explorer: string;
};

export type ChainView = {
  chain: boolean;
  indexed?: boolean;
  block?: string;
  names?: string[];
  prices?: number[];
  holders: Array<{
    address: `0x${string}`;
    label: string;
    sharesLabel: string;
    value: number;
    pnl: number;
    pnlLabel: string;
    explorer: string;
  }>;
  positions: Array<{
    address: `0x${string}`;
    label: string;
    sharesLabel: string;
    avgLabel: string;
    pnl: number;
    pnlLabel: string;
    explorer: string;
  }>;
  activity: Array<{
    id: string;
    address: `0x${string}`;
    side: "buy" | "sell";
    label: string;
    amountLabel: string;
    priceLabel: string;
    block: string;
    explorer: string;
  }>;
  traders: Record<string, TraderBadge>;
};

export type SocialStatus = { mode: SocialMode; notice: string | null; chainId: number };

const HEADERS = { "content-type": "application/json", "x-polysium-csrf": "1" };

export function socialUrl(path: string): string {
  if (typeof window === "undefined") return path;
  const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
  return `${prefix}${path}`;
}

export class SocialError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({ error: "Comments coming soon" }))) as T & {
    error?: string;
  };
  if (!response.ok) throw new SocialError(data.error || "Comments coming soon", response.status);
  return data;
}

export function socialGet<T>(path: string): Promise<T> {
  return fetch(socialUrl(path), { credentials: "same-origin" }).then((response) =>
    parse<T>(response),
  );
}

export function socialSend<T>(path: string, body: unknown): Promise<T> {
  return fetch(socialUrl(path), {
    method: "POST",
    credentials: "same-origin",
    headers: HEADERS,
    body: JSON.stringify(body),
  }).then((response) => parse<T>(response));
}

export async function signInSocial(
  address: `0x${string}`,
  signMessage: (message: string) => Promise<`0x${string}`>,
) {
  const issued = await socialSend<{ message: string }>("/api/social/auth/nonce", { address });
  const signature = await signMessage(issued.message);
  return socialSend<{ address: string }>("/api/social/auth/verify", {
    message: issued.message,
    signature,
  });
}

export function signOutSocial() {
  return socialSend<{ ok: boolean }>("/api/social/auth/logout", {});
}

export function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function relativeTime(at: number, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}
