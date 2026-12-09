import { createMarketParams, midCents, midKey, type CreateMarketParams, type RawOutcome } from "@/lib/hip4";
import { createLru, createRateLimit } from "@/lib/hip4-cache";

const INFO = "https://api.hyperliquid.xyz/info";
const TTL_MS = 8_000;
const cache = createLru(64, TTL_MS);
export const hip4RateLimit = createRateLimit(30, 120, 60_000);

type OutcomeMeta = { outcomes?: RawOutcome[] };

export type Hip4Quote = { yesMid: string; cents: number };

export type Hip4Payload = {
  ok: true;
  outcomes?: CreateMarketParams[];
  quotes: Record<string, Hip4Quote>;
  settlements: Record<string, unknown>;
};

async function postInfo(body: unknown): Promise<unknown> {
  const key = JSON.stringify(body);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const response = await fetch(INFO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: key,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Hyperliquid ${response.status}`);
  const value: unknown = await response.json();
  cache.set(key, value);
  return value;
}

function quoteFor(mids: Record<string, string>, outcomeId: number): Hip4Quote | null {
  const yesMid = mids[midKey(outcomeId, 0)];
  if (!yesMid) return null;
  const cents = midCents(yesMid);
  if (cents === null) return null;
  return { yesMid, cents };
}

function asMids(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const mids: Record<string, string> = {};
  for (const [key, mid] of Object.entries(value)) {
    if (typeof mid === "string") mids[key] = mid;
  }
  return mids;
}

export async function loadHip4(request: { list: boolean; settle: number[] }): Promise<Hip4Payload | { ok: false }> {
  const settle = [...new Set(request.settle.filter((id) => Number.isInteger(id) && id >= 0))].slice(0, 32);
  const needMids = request.list || settle.length > 0;
  if (!request.list && settle.length === 0) return { ok: false };

  let meta: OutcomeMeta | null = null;
  let mids: Record<string, string> | null = null;
  try {
    const jobs: Promise<unknown>[] = [];
    if (request.list) jobs.push(postInfo({ type: "outcomeMeta" }));
    if (needMids) jobs.push(postInfo({ type: "allMids" }));
    const results = await Promise.all(jobs);
    let index = 0;
    if (request.list) {
      const raw = results[index];
      index += 1;
      meta = raw && typeof raw === "object" ? (raw as OutcomeMeta) : null;
    }
    if (needMids) mids = asMids(results[index]);
  } catch {
    meta = null;
    mids = null;
  }

  const outcomes: CreateMarketParams[] = [];
  if (request.list && meta?.outcomes && mids) {
    for (const outcome of meta.outcomes) {
      if (!outcome || typeof outcome.outcome !== "number" || typeof outcome.description !== "string") continue;
      const params = createMarketParams(outcome, mids[midKey(outcome.outcome, 0)]);
      if (params) outcomes.push(params);
    }
    outcomes.sort((a, b) => a.hlOutcome - b.hlOutcome);
  }

  const quotes: Record<string, Hip4Quote> = {};
  if (mids) {
    const ids = new Set<number>(settle);
    for (const outcome of outcomes) ids.add(outcome.hlOutcome);
    for (const id of ids) {
      const quote = quoteFor(mids, id);
      if (quote) quotes[String(id)] = quote;
    }
  }

  const settlements: Record<string, unknown> = {};
  await Promise.all(
    settle.map(async (id) => {
      try {
        settlements[String(id)] = await postInfo({ type: "settledOutcome", outcome: id });
      } catch {
        /* leave the id out so the UI shows nothing for this outcome */
      }
    }),
  );

  if (request.list && (!meta?.outcomes || !mids)) return { ok: false };
  if (!request.list && !mids && Object.keys(settlements).length === 0) return { ok: false };

  return {
    ok: true,
    ...(request.list ? { outcomes } : {}),
    quotes,
    settlements,
  };
}
