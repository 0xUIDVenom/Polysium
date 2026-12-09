import deployed from "../../../public/deployments/99901.json" with { type: "json" };

const ROUND_STEP = 300;
const ROUND_ASSETS = new Set(["btc", "eth", "sol", "hype"]);

export type ResolvedMarket = { key: string; onchainId: number | null };

export function catalogMarkets(): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of deployed.markets ?? []) {
    if (typeof row.id === "string" && Number.isInteger(row.onchainId))
      map.set(row.id, row.onchainId);
  }
  return map;
}

/**
 * Exchange slugs from the deployment file, plus a 5-minute round key
 * `round:<asset>:<unix>` for the last day and the next window only.
 * Anything else is rejected so a free-text key cannot be pre-filled.
 */
export function resolveMarketKey(
  key: string,
  nowMs: number,
  catalog: Map<string, number> = catalogMarkets(),
): ResolvedMarket | null {
  if (catalog.has(key)) return { key, onchainId: catalog.get(key) ?? null };
  const match = /^round:(btc|eth|sol|hype):(\d{10})$/.exec(key);
  if (!match || !ROUND_ASSETS.has(match[1])) return null;
  const start = Number(match[2]);
  if (!Number.isFinite(start) || start % ROUND_STEP !== 0) return null;
  const nowSec = Math.floor(nowMs / 1000);
  if (start < nowSec - 24 * 3600 || start > nowSec + ROUND_STEP) return null;
  return { key, onchainId: null };
}

export function encodeCursor(createdAt: number, id: string): string {
  return `${createdAt}:${id}`;
}

export function decodeCursor(value: string): { createdAt: number; id: string } | null {
  const match = /^(\d+):([a-z0-9_]+)$/.exec(value);
  if (!match) return null;
  return { createdAt: Number(match[1]), id: match[2] };
}
