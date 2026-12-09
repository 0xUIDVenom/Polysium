/**
 * Server-only 0x proxy. The key is read from process.env.ZEROX_API_KEY.
 * Do not import this module from a client component.
 */
import { env } from "./env.server.ts";
import {
  type CacheStore,
  cacheableLookup,
  cacheKey,
  clientIp,
  GLOBAL_RATE_LIMIT,
  LruCache,
  originAllowed,
  readCache,
  responseLeaksSecret,
  takeRateLimit,
  validateZeroExQuery,
  writeCache,
  ZEROX_VERSION,
} from "./zerox-proxy.ts";

if (typeof window !== "undefined") {
  throw new Error("zerox.server is server-only.");
}

const buckets = new Map<string, number[]>();
const globalBuckets = new Map<string, number[]>();
const cache = new LruCache();

export type ZeroExDeps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  apiKey?: string;
  buckets?: Map<string, number[]>;
  globalBuckets?: Map<string, number[]>;
  cache?: CacheStore;
};

const MISSING_KEY = "ZEROX_API_KEY is not set on the server.";

export async function proxyZeroEx(request: Request, deps: ZeroExDeps = {}): Promise<Response> {
  if (request.method !== "GET") {
    return Response.json(
      { error: "Method not allowed." },
      { status: 405, headers: { allow: "GET" } },
    );
  }
  const allowed = originAllowed(request);
  if (!allowed.ok) return Response.json({ error: allowed.error }, { status: 403 });

  const apiKey = (deps.apiKey !== undefined ? deps.apiKey : env("ZEROX_API_KEY"))?.trim() ?? "";
  if (!apiKey) {
    return Response.json({ error: MISSING_KEY }, { status: 503 });
  }

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return Response.json({ error: "Bad request URL." }, { status: 400 });
  }
  const now = deps.now ?? Date.now;
  const stamp = now();
  const limit = takeRateLimit(clientIp(request), stamp, deps.buckets ?? buckets);
  if (!limit.ok) {
    return Response.json(
      { error: "Too many quote requests. Try again shortly." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSec) } },
    );
  }
  const globalLimit = takeRateLimit("global", stamp, deps.globalBuckets ?? globalBuckets, GLOBAL_RATE_LIMIT);
  if (!globalLimit.ok) {
    return Response.json(
      { error: "The quote service is busy. Try again shortly." },
      { status: 429, headers: { "retry-after": String(globalLimit.retryAfterSec) } },
    );
  }

  const planned = validateZeroExQuery(url.searchParams);
  if (!planned.ok) return Response.json({ error: planned.error }, { status: planned.status });

  const store = deps.cache ?? cache;
  const shareable = cacheableLookup(planned.endpoint, planned.search);
  const key = cacheKey(planned.endpoint, planned.search);
  const hit = shareable ? readCache(key, now(), store) : null;
  if (hit) {
    return new Response(hit, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": `private, max-age=${Math.max(1, Math.floor(planned.ttlMs / 1000))}`,
      },
    });
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await fetchImpl(planned.url, {
      method: "GET",
      redirect: "manual",
      headers: {
        accept: "application/json",
        "0x-api-key": apiKey,
        "0x-version": ZEROX_VERSION,
      },
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    return Response.json({ error: "0x did not respond." }, { status: 502 });
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    return Response.json({ error: "0x redirected the quote request." }, { status: 502 });
  }

  const text = await upstream.text();
  if (responseLeaksSecret(text, apiKey)) {
    return Response.json({ error: "Upstream response was discarded." }, { status: 502 });
  }
  if (text.length > 1_000_000) {
    return Response.json({ error: "0x returned a response that is too large." }, { status: 502 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return Response.json(
      { error: "0x returned a non-JSON response.", upstreamStatus: upstream.status },
      { status: 502 },
    );
  }
  if (parsed === null || typeof parsed !== "object") {
    return Response.json(
      { error: "0x returned a non-JSON response.", upstreamStatus: upstream.status },
      { status: 502 },
    );
  }

  if (shareable && upstream.status === 200 && text.length < 262_144) {
    writeCache(key, now() + planned.ttlMs, text, store);
  }
  return Response.json(parsed, {
    status: upstream.status,
    headers: {
      "cache-control":
        upstream.status === 200
          ? `private, max-age=${Math.max(1, Math.floor(planned.ttlMs / 1000))}`
          : "private, max-age=0",
    },
  });
}
