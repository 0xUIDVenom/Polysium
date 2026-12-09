/**
 * Pure validation for the /api/zerox proxy.
 *
 * Upstream paths and parameters are the documented 0x Swap API v2
 * (Allowance Holder) and Cross-Chain API fields:
 * https://docs.0x.org/api-reference/evm-ap-is/swap/allowanceholder-getprice
 * https://docs.0x.org/api-reference/evm-ap-is/swap/allowanceholder-getquote
 * https://docs.0x.org/api-reference/evm-ap-is/swap/chains
 * https://docs.0x.org/api-reference/cross-chain-ap-is/cross-chain/cross-chain-get-quotes
 * https://docs.0x.org/api-reference/cross-chain-ap-is/cross-chain/cross-chain-get-status
 *
 * Chain ids are the EVM ids from
 * https://docs.0x.org/docs/introduction/supported-chains (December 2026).
 * The proxy does not accept chain names, fee-recipient overrides, or any
 * path outside this list. Deposit quotes buy Elysium USDC on chain 99901.
 */

export const ZEROX_ORIGIN = "https://api.0x.org";
export const ZEROX_VERSION = "v2";
export const ELYSIUM_CHAIN_ID = 99901;
/** Quote token on Elysium mainnet. `decimals()` is 6. See deployments/99901.json. */
export const ELYSIUM_USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65";
/** Native-asset placeholder from the 0x native-token guide. */
export const NATIVE_TOKEN = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

/** Requests per IP per window. One deposit dialog polls inside this budget. */
export const RATE_LIMIT = 45;
/** Shared cap across every client, so one pool of IPs cannot drain the key. */
export const GLOBAL_RATE_LIMIT = 300;
export const RATE_WINDOW_MS = 60_000;
export const CACHE_MAX = 64;

const ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const TX_HASH = /^0x[a-fA-F0-9]{64}$/;
const QUOTE_ID = /^0x[a-fA-F0-9]{8,128}$/;
const BASE_UNITS = /^(?:0|[1-9]\d{0,77})$/;
const UINT = /^(?:0|[1-9]\d{0,9})$/;

/**
 * Swap API and Cross-Chain API EVM chain ids from the supported-chains page.
 * Solana, Tron, Bitcoin, and HyperCore are omitted: this app signs with an EVM wallet.
 */
export const ZEROX_EVM_CHAIN_IDS: readonly number[] = [
  1, 10, 56, 130, 137, 143, 146, 480, 999, 2741, 4217, 4663, 5000, 5042, 9745, 8453, 42161, 43114,
  57073, 59144, 80094, 534352, 99901,
];

const CHAIN_IDS = new Set(ZEROX_EVM_CHAIN_IDS);

export const ENDPOINTS = {
  "swap-price": { path: "/swap/allowance-holder/price", ttlMs: 8_000 },
  "swap-quote": { path: "/swap/allowance-holder/quote", ttlMs: 5_000 },
  "swap-chains": { path: "/swap/chains", ttlMs: 60_000 },
  "cross-quotes": { path: "/cross-chain/quotes", ttlMs: 5_000 },
  "cross-status": { path: "/cross-chain/status", ttlMs: 3_000 },
} as const;

export type EndpointId = keyof typeof ENDPOINTS;

const SWAP_PARAMS = [
  "chainId",
  "buyToken",
  "sellToken",
  "sellAmount",
  "buyAmount",
  "taker",
  "recipient",
  "slippageBps",
] as const;
const CROSS_QUOTE_PARAMS = [
  "originChain",
  "destinationChain",
  "sellToken",
  "buyToken",
  "sellAmount",
  "originAddress",
  "destinationAddress",
  "slippageBps",
  "sortQuotesBy",
  "maxNumQuotes",
] as const;
const CROSS_STATUS_PARAMS = ["originChain", "originTxHash", "quoteId"] as const;

export type ZeroExPlan = {
  ok: true;
  endpoint: EndpointId;
  path: string;
  search: URLSearchParams;
  url: string;
  ttlMs: number;
};

export type ZeroExRejection = { ok: false; status: number; error: string };

export function isZeroExChainId(value: number): boolean {
  return CHAIN_IDS.has(value);
}

export function isAddress(value: string): boolean {
  return ADDRESS.test(value);
}

function reject(error: string, status = 400): ZeroExRejection {
  return { ok: false, status, error };
}

function chainParam(value: string, field: string): number | ZeroExRejection {
  if (!/^[1-9]\d{0,8}$/.test(value)) return reject(`${field} must be a decimal chain id.`);
  const id = Number(value);
  if (!isZeroExChainId(id)) return reject(`${field} is not a 0x EVM chain id.`);
  return id;
}

function addressParam(value: string, field: string, native = false): string | ZeroExRejection {
  if (!ADDRESS.test(value)) return reject(`${field} must be a 0x address.`);
  if (native && value.toLowerCase() === NATIVE_TOKEN.toLowerCase()) return NATIVE_TOKEN;
  return value;
}

function unitsParam(value: string, field: string): string | ZeroExRejection {
  if (!BASE_UNITS.test(value) || value === "0")
    return reject(`${field} must be a positive integer in base units.`);
  return value;
}

function slippageParam(value: string): string | ZeroExRejection {
  if (!UINT.test(value)) return reject("slippageBps must be an integer.");
  const n = Number(value);
  if (n > 10_000) return reject("slippageBps must be from 0 to 10000.");
  return String(n);
}

function unknownParams(params: URLSearchParams, allowed: readonly string[]): string | null {
  for (const key of params.keys()) {
    if (key === "endpoint") continue;
    if (!allowed.includes(key)) return key;
  }
  return null;
}

function requireParam(params: URLSearchParams, key: string): string | ZeroExRejection {
  const value = params.get(key)?.trim() ?? "";
  if (!value) return reject(`Missing ${key}.`);
  return value;
}

function isRejection(value: unknown): value is ZeroExRejection {
  return Boolean(value) && typeof value === "object" && (value as ZeroExRejection).ok === false;
}

export function validateZeroExQuery(params: URLSearchParams): ZeroExPlan | ZeroExRejection {
  const endpoint = params.get("endpoint")?.trim() ?? "";
  if (!endpoint) return reject("Missing endpoint.");
  if (!Object.hasOwn(ENDPOINTS, endpoint)) return reject("Endpoint is not allowed.");
  const id = endpoint as EndpointId;
  const spec = ENDPOINTS[id];
  const search = new URLSearchParams();

  if (id === "swap-chains") {
    const extra = unknownParams(params, []);
    if (extra) return reject(`Unknown parameter: ${extra}.`);
    return plan(id, spec.path, search, spec.ttlMs);
  }

  if (id === "swap-price" || id === "swap-quote") {
    const extra = unknownParams(params, SWAP_PARAMS);
    if (extra) return reject(`Unknown parameter: ${extra}.`);
    const chainRaw = requireParam(params, "chainId");
    if (isRejection(chainRaw)) return chainRaw;
    const chainId = chainParam(chainRaw, "chainId");
    if (isRejection(chainId)) return chainId;
    if (chainId !== ELYSIUM_CHAIN_ID)
      return reject("Same-chain swaps are only quoted on Elysium (99901).");
    const buyRaw = requireParam(params, "buyToken");
    if (isRejection(buyRaw)) return buyRaw;
    const buyToken = addressParam(buyRaw, "buyToken");
    if (isRejection(buyToken)) return buyToken;
    if (buyToken.toLowerCase() !== ELYSIUM_USDC.toLowerCase())
      return reject("buyToken must be Elysium USDC.");
    const sellRaw = requireParam(params, "sellToken");
    if (isRejection(sellRaw)) return sellRaw;
    const sellToken = addressParam(sellRaw, "sellToken", true);
    if (isRejection(sellToken)) return sellToken;
    const sellAmount = params.get("sellAmount")?.trim() ?? "";
    const buyAmount = params.get("buyAmount")?.trim() ?? "";
    if (sellAmount && buyAmount) return reject("Send sellAmount or buyAmount, not both.");
    if (!sellAmount && !buyAmount) return reject("Missing sellAmount or buyAmount.");
    if (sellAmount) {
      const units = unitsParam(sellAmount, "sellAmount");
      if (isRejection(units)) return units;
      search.set("sellAmount", units);
    } else {
      const units = unitsParam(buyAmount, "buyAmount");
      if (isRejection(units)) return units;
      search.set("buyAmount", units);
    }
    search.set("chainId", String(chainId));
    search.set("buyToken", ELYSIUM_USDC);
    search.set("sellToken", sellToken);
    const taker = optionalAddress(params, "taker");
    if (isRejection(taker)) return taker;
    if (taker) search.set("taker", taker);
    const recipient = optionalAddress(params, "recipient");
    if (isRejection(recipient)) return recipient;
    if (recipient) search.set("recipient", recipient);
    const slippage = optionalSlippage(params);
    if (isRejection(slippage)) return slippage;
    if (slippage) search.set("slippageBps", slippage);
    return plan(id, spec.path, search, spec.ttlMs);
  }

  if (id === "cross-quotes") {
    const extra = unknownParams(params, CROSS_QUOTE_PARAMS);
    if (extra) return reject(`Unknown parameter: ${extra}.`);
    const originRaw = requireParam(params, "originChain");
    if (isRejection(originRaw)) return originRaw;
    const origin = chainParam(originRaw, "originChain");
    if (isRejection(origin)) return origin;
    const destinationRaw = requireParam(params, "destinationChain");
    if (isRejection(destinationRaw)) return destinationRaw;
    const destination = chainParam(destinationRaw, "destinationChain");
    if (isRejection(destination)) return destination;
    if (destination !== ELYSIUM_CHAIN_ID)
      return reject("destinationChain must be Elysium (99901).");
    if (origin === destination) return reject("Same-chain swaps use the Swap API.");
    const sellRaw = requireParam(params, "sellToken");
    if (isRejection(sellRaw)) return sellRaw;
    const sellToken = addressParam(sellRaw, "sellToken", true);
    if (isRejection(sellToken)) return sellToken;
    const buyRaw = requireParam(params, "buyToken");
    if (isRejection(buyRaw)) return buyRaw;
    const buyToken = addressParam(buyRaw, "buyToken");
    if (isRejection(buyToken)) return buyToken;
    if (buyToken.toLowerCase() !== ELYSIUM_USDC.toLowerCase())
      return reject("buyToken must be Elysium USDC.");
    const sellAmountRaw = requireParam(params, "sellAmount");
    if (isRejection(sellAmountRaw)) return sellAmountRaw;
    const sellAmount = unitsParam(sellAmountRaw, "sellAmount");
    if (isRejection(sellAmount)) return sellAmount;
    const originAddressRaw = requireParam(params, "originAddress");
    if (isRejection(originAddressRaw)) return originAddressRaw;
    const originAddress = addressParam(originAddressRaw, "originAddress");
    if (isRejection(originAddress)) return originAddress;
    const destinationAddress = optionalAddress(params, "destinationAddress");
    if (isRejection(destinationAddress)) return destinationAddress;
    const sort = params.get("sortQuotesBy")?.trim() ?? "";
    if (sort !== "price" && sort !== "speed") return reject("sortQuotesBy must be price or speed.");
    const slippage = optionalSlippage(params);
    if (isRejection(slippage)) return slippage;
    const maxRaw = params.get("maxNumQuotes")?.trim() ?? "";
    if (maxRaw) {
      if (!/^[1-9]\d?$/.test(maxRaw) || Number(maxRaw) > 10)
        return reject("maxNumQuotes must be from 1 to 10.");
    }
    search.set("originChain", String(origin));
    search.set("destinationChain", String(ELYSIUM_CHAIN_ID));
    search.set("sellToken", sellToken);
    search.set("buyToken", ELYSIUM_USDC);
    search.set("sellAmount", sellAmount);
    search.set("originAddress", originAddress);
    if (destinationAddress) search.set("destinationAddress", destinationAddress);
    search.set("sortQuotesBy", sort);
    if (slippage) search.set("slippageBps", slippage);
    if (maxRaw) search.set("maxNumQuotes", String(Number(maxRaw)));
    return plan(id, spec.path, search, spec.ttlMs);
  }

  const extra = unknownParams(params, CROSS_STATUS_PARAMS);
  if (extra) return reject(`Unknown parameter: ${extra}.`);
  const originRaw = requireParam(params, "originChain");
  if (isRejection(originRaw)) return originRaw;
  const origin = chainParam(originRaw, "originChain");
  if (isRejection(origin)) return origin;
  const hash = params.get("originTxHash")?.trim() ?? "";
  if (!hash) return reject("Missing originTxHash.");
  if (!TX_HASH.test(hash)) return reject("originTxHash must be a 32-byte hex hash.");
  const quoteId = params.get("quoteId")?.trim() ?? "";
  if (quoteId && !QUOTE_ID.test(quoteId)) return reject("quoteId is not a 0x hex id.");
  search.set("originChain", String(origin));
  search.set("originTxHash", hash);
  if (quoteId) search.set("quoteId", quoteId);
  return plan(id, spec.path, search, spec.ttlMs);
}

function optionalAddress(params: URLSearchParams, key: string): string | null | ZeroExRejection {
  const raw = params.get(key)?.trim() ?? "";
  if (!raw) return null;
  return addressParam(raw, key);
}

function optionalSlippage(params: URLSearchParams): string | null | ZeroExRejection {
  const raw = params.get("slippageBps")?.trim() ?? "";
  if (!raw) return null;
  return slippageParam(raw);
}

function plan(
  endpoint: EndpointId,
  path: string,
  search: URLSearchParams,
  ttlMs: number,
): ZeroExPlan {
  const qs = search.toString();
  return {
    ok: true,
    endpoint,
    path,
    search,
    url: `${ZEROX_ORIGIN}${path}${qs ? `?${qs}` : ""}`,
    ttlMs,
  };
}

export type CacheEntry = { expires: number; body: string };

export type CacheStore = {
  get(key: string): CacheEntry | undefined;
  set(key: string, value: CacheEntry): void;
  delete(key: string): void;
};

/** Bounded cache. Map insertion order is the LRU order: oldest key is first. */
export class LruCache implements CacheStore {
  private readonly map = new Map<string, CacheEntry>();
  private readonly max: number;
  constructor(max = CACHE_MAX) {
    this.max = max;
  }
  get size() {
    return this.map.size;
  }
  get(key: string): CacheEntry | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }
  set(key: string, value: CacheEntry) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  delete(key: string) {
    this.map.delete(key);
  }
}

export function cacheKey(endpoint: string, search: URLSearchParams): string {
  const keys = [...new Set(search.keys())].sort();
  return `${endpoint}?${keys.map((key) => `${key}=${search.get(key) ?? ""}`).join("&")}`;
}

/**
 * Price lookups and the chain list are shared. Firm quotes and status are
 * taker-bound, so they are never cached.
 */
export function cacheableLookup(endpoint: string, search: URLSearchParams): boolean {
  if (endpoint === "swap-chains") return true;
  if (endpoint !== "swap-price") return false;
  return !search.has("taker") && !search.has("recipient");
}

export function readCache(key: string, now: number, cache: CacheStore): string | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires <= now) {
    cache.delete(key);
    return null;
  }
  return hit.body;
}

export function writeCache(key: string, expires: number, body: string, cache: CacheStore): void {
  cache.set(key, { expires, body });
}

export function takeRateLimit(
  ip: string,
  now: number,
  buckets: Map<string, number[]>,
  limit = RATE_LIMIT,
): { ok: true } | { ok: false; retryAfterSec: number } {
  if (buckets.size > 2_000) {
    for (const [key, stamps] of buckets) {
      if (stamps.every((stamp) => stamp <= now - RATE_WINDOW_MS)) buckets.delete(key);
    }
  }
  const windowStart = now - RATE_WINDOW_MS;
  const prev = (buckets.get(ip) ?? []).filter((stamp) => stamp > windowStart);
  if (prev.length >= limit) {
    buckets.set(ip, prev);
    const retryAfterSec = Math.max(1, Math.ceil((prev[0]! + RATE_WINDOW_MS - now) / 1000));
    return { ok: false, retryAfterSec };
  }
  prev.push(now);
  buckets.set(ip, prev);
  return { ok: true };
}

const IP = /^[0-9a-fA-F:.]{3,64}$/;

/**
 * Vercel overwrites `x-real-ip` with the platform client. `request.ip` is the
 * same value when the runtime attaches it. `x-forwarded-for` is ignored
 * because the caller can prepend a spoofed hop.
 */
export function clientIp(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim() ?? "";
  if (IP.test(real)) return real;
  const attached = (request as Request & { ip?: unknown }).ip;
  if (typeof attached === "string" && IP.test(attached.trim())) return attached.trim();
  return "unknown";
}

const APP_HOSTS = new Set(["polysium.app", "www.polysium.app", "localhost:8080", "127.0.0.1:8080"]);

/** Browser calls must come from this deployment or the public site. */
export function originAllowed(request: Request): { ok: true } | { ok: false; error: string } {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!origin) {
    if (site === "cross-site" || site === "same-site") {
      return { ok: false, error: "Cross-site quote requests are refused." };
    }
    return { ok: true };
  }
  let host = "";
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, error: "Origin is not allowed." };
    }
    host = parsed.host;
  } catch {
    return { ok: false, error: "Origin is not allowed." };
  }
  const forwarded = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    ?.trim();
  if (forwarded && host === forwarded) return { ok: true };
  if (APP_HOSTS.has(host)) return { ok: true };
  return { ok: false, error: "Origin is not allowed." };
}

/** True when an upstream body echoes the server key. Those responses are dropped. */
export function responseLeaksSecret(body: string, secret: string): boolean {
  return secret.length > 0 && body.includes(secret);
}
