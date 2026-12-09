import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ELYSIUM_CHAIN_ID,
  ELYSIUM_USDC,
  ENDPOINTS,
  NATIVE_TOKEN,
  RATE_LIMIT,
  RATE_WINDOW_MS,
  ZEROX_ORIGIN,
  ZEROX_VERSION,
  cacheKey,
  clientIp,
  originAllowed,
  cacheableLookup,
  LruCache,
  GLOBAL_RATE_LIMIT,
  readCache,
  responseLeaksSecret,
  takeRateLimit,
  validateZeroExQuery,
  writeCache,
  type CacheEntry,
} from "./zerox-proxy.ts";

const WALLET = "0x1111111111111111111111111111111111111111";
const SELL = "0x2222222222222222222222222222222222222222";
const HASH = `0x${"ab".repeat(32)}`;

function query(params: Record<string, string>) {
  return validateZeroExQuery(new URLSearchParams(params));
}

describe("validateZeroExQuery", () => {
  it("quotes a same-chain Elysium swap and canonicalizes native ETH", () => {
    const plan = query({
      endpoint: "swap-price",
      chainId: "99901",
      buyToken: ELYSIUM_USDC.toLowerCase(),
      sellToken: NATIVE_TOKEN.toLowerCase(),
      sellAmount: "1000000000000000000",
      taker: WALLET,
      slippageBps: "100",
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.path, "/swap/allowance-holder/price");
    assert.equal(plan.url.startsWith(`${ZEROX_ORIGIN}/swap/allowance-holder/price?`), true);
    assert.equal(plan.search.get("chainId"), String(ELYSIUM_CHAIN_ID));
    assert.equal(plan.search.get("buyToken"), ELYSIUM_USDC);
    assert.equal(plan.search.get("sellToken"), NATIVE_TOKEN);
    assert.equal(plan.search.get("taker"), WALLET);
    assert.equal(plan.search.has("endpoint"), false);
    assert.equal(plan.url.includes("api-key"), false);
    assert.equal(ZEROX_VERSION, "v2");
  });

  it("builds a firm quote URL with buyAmount when sellAmount is absent", () => {
    const plan = query({
      endpoint: "swap-quote",
      chainId: "99901",
      buyToken: ELYSIUM_USDC,
      sellToken: SELL,
      buyAmount: "2500000",
      recipient: WALLET,
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.path, ENDPOINTS["swap-quote"].path);
    assert.equal(plan.search.get("buyAmount"), "2500000");
    assert.equal(plan.search.get("sellAmount"), null);
    assert.equal(plan.search.get("recipient"), WALLET);
  });

  it("rejects unknown endpoints, fee overrides, and both amounts", () => {
    assert.equal(query({ endpoint: "swap/permit2/quote" }).ok, false);
    const missingEndpoint = query({});
    assert.equal(missingEndpoint.ok, false);
    if (!missingEndpoint.ok) assert.equal(missingEndpoint.error, "Missing endpoint.");
    const fee = query({
      endpoint: "swap-price",
      chainId: "99901",
      buyToken: ELYSIUM_USDC,
      sellToken: SELL,
      sellAmount: "1",
      swapFeeRecipient: WALLET,
    });
    assert.equal(fee.ok, false);
    if (fee.ok) return;
    assert.match(fee.error, /Unknown parameter: swapFeeRecipient/);
    const both = query({
      endpoint: "swap-quote",
      chainId: "99901",
      buyToken: ELYSIUM_USDC,
      sellToken: SELL,
      sellAmount: "1",
      buyAmount: "1",
    });
    assert.equal(both.ok, false);
    if (both.ok) return;
    assert.match(both.error, /not both/);
  });

  it("rejects bad chain ids, addresses, and amounts", () => {
    const cases: Record<string, string>[] = [
      {
        endpoint: "swap-price",
        chainId: "1",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "1",
      },
      {
        endpoint: "swap-price",
        chainId: "1338",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "1",
      },
      {
        endpoint: "swap-price",
        chainId: "base",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "1",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: SELL,
        sellToken: NATIVE_TOKEN,
        sellAmount: "1",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: ELYSIUM_USDC,
        sellToken: "not-an-address",
        sellAmount: "1",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "0",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "1.5",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "-1",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        sellAmount: "1",
        slippageBps: "10001",
      },
      {
        endpoint: "swap-price",
        chainId: "99901",
        buyToken: ELYSIUM_USDC,
        sellToken: SELL,
        taker: "0x123",
      },
    ];
    for (const params of cases) {
      const plan = query(params);
      assert.equal(plan.ok, false, JSON.stringify(params));
    }
    const missing = query({
      endpoint: "swap-price",
      buyToken: ELYSIUM_USDC,
      sellToken: SELL,
      sellAmount: "1",
    });
    assert.equal(missing.ok, false);
    if (missing.ok) return;
    assert.equal(missing.error, "Missing chainId.");
  });

  it("forwards a cross-chain quote only into Elysium USDC", () => {
    const plan = query({
      endpoint: "cross-quotes",
      originChain: "8453",
      destinationChain: "99901",
      sellToken: NATIVE_TOKEN,
      buyToken: ELYSIUM_USDC,
      sellAmount: "1000000",
      originAddress: WALLET,
      destinationAddress: WALLET,
      sortQuotesBy: "price",
      maxNumQuotes: "1",
      slippageBps: "100",
    });
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.path, "/cross-chain/quotes");
    assert.equal(plan.search.get("originChain"), "8453");
    assert.equal(plan.search.get("destinationChain"), "99901");
    assert.equal(plan.search.get("sortQuotesBy"), "price");
    assert.equal(plan.search.get("feeRecipient"), null);

    const wrongDest = query({
      endpoint: "cross-quotes",
      originChain: "8453",
      destinationChain: "42161",
      sellToken: SELL,
      buyToken: ELYSIUM_USDC,
      sellAmount: "1",
      originAddress: WALLET,
      sortQuotesBy: "speed",
    });
    assert.equal(wrongDest.ok, false);
    if (wrongDest.ok) return;
    assert.match(wrongDest.error, /99901/);

    const same = query({
      endpoint: "cross-quotes",
      originChain: "99901",
      destinationChain: "99901",
      sellToken: SELL,
      buyToken: ELYSIUM_USDC,
      sellAmount: "1",
      originAddress: WALLET,
      sortQuotesBy: "price",
    });
    assert.equal(same.ok, false);
    const noSort = query({
      endpoint: "cross-quotes",
      originChain: "1",
      destinationChain: "99901",
      sellToken: SELL,
      buyToken: ELYSIUM_USDC,
      sellAmount: "1",
      originAddress: WALLET,
    });
    assert.equal(noSort.ok, false);
    const bridges = query({
      endpoint: "cross-quotes",
      originChain: "1",
      destinationChain: "99901",
      sellToken: SELL,
      buyToken: ELYSIUM_USDC,
      sellAmount: "1",
      originAddress: WALLET,
      sortQuotesBy: "price",
      includedBridges: "relay",
    });
    assert.equal(bridges.ok, false);
  });

  it("accepts status lookups and the chain list, and nothing else", () => {
    const chains = query({ endpoint: "swap-chains" });
    assert.equal(chains.ok, true);
    if (!chains.ok) return;
    assert.equal(chains.url, `${ZEROX_ORIGIN}/swap/chains`);
    assert.equal(query({ endpoint: "swap-chains", chainId: "1" }).ok, false);

    const status = query({
      endpoint: "cross-status",
      originChain: "8453",
      originTxHash: HASH,
      quoteId: "0x0d2804bc7404160d778f0f7f4ec037a2",
    });
    assert.equal(status.ok, true);
    if (!status.ok) return;
    assert.equal(status.path, "/cross-chain/status");
    assert.equal(status.search.get("originTxHash"), HASH);
    assert.equal(
      query({ endpoint: "cross-status", originChain: "8453", originTxHash: "0x1234" }).ok,
      false,
    );
    const missingHash = query({ endpoint: "cross-status", originChain: "8453" });
    assert.equal(missingHash.ok, false);
    if (!missingHash.ok) assert.equal(missingHash.error, "Missing originTxHash.");
  });
});

describe("rate limit and cache", () => {
  it("limits each IP inside the window and resets after it", () => {
    const buckets = new Map<string, number[]>();
    const start = 1_000_000;
    for (let i = 0; i < RATE_LIMIT; i += 1) {
      assert.equal(takeRateLimit("1.2.3.4", start + i, buckets).ok, true);
    }
    const blocked = takeRateLimit("1.2.3.4", start + RATE_LIMIT, buckets);
    assert.equal(blocked.ok, false);
    if (blocked.ok) return;
    assert.ok(blocked.retryAfterSec >= 1);
    assert.equal(takeRateLimit("5.6.7.8", start, buckets).ok, true);
    const later = takeRateLimit("1.2.3.4", start + RATE_WINDOW_MS + 5, buckets);
    assert.equal(later.ok, true);
  });

  it("uses x-real-ip or request.ip and ignores a spoofed x-forwarded-for", () => {
    const spoofed = new Request("https://polysium.app/api/zerox", {
      headers: { "x-forwarded-for": "203.0.113.8, 10.0.0.1", "x-real-ip": "198.51.100.4" },
    });
    assert.equal(clientIp(spoofed), "198.51.100.4");
    const attached = new Request("https://polysium.app/api/zerox", {
      headers: { "x-forwarded-for": "203.0.113.8" },
    });
    Object.assign(attached, { ip: "2001:db8::1" });
    assert.equal(clientIp(attached), "2001:db8::1");
    assert.equal(clientIp(new Request("https://polysium.app/api/zerox", { headers: { "x-forwarded-for": "203.0.113.8" } })), "unknown");
  });

  it("expires cache entries and never treats the API key as part of the key", () => {
    const cache = new Map<string, CacheEntry>();
    const search = new URLSearchParams({ chainId: "99901", sellToken: SELL });
    const key = cacheKey("swap-price", search);
    assert.equal(key.includes("secret"), false);
    writeCache(key, 5_000, '{"ok":true}', cache);
    assert.equal(readCache(key, 4_000, cache), '{"ok":true}');
    assert.equal(readCache(key, 5_000, cache), null);
    assert.equal(responseLeaksSecret('{"note":"super-secret-key"}', "super-secret-key"), true);
    assert.equal(responseLeaksSecret('{"zid":"abc"}', "super-secret-key"), false);
  });

  it("keeps an LRU of price lookups and drops taker-bound quotes", () => {
    const cache = new LruCache(2);
    writeCache("a", 10_000, "1", cache);
    writeCache("b", 10_000, "2", cache);
    assert.equal(readCache("a", 1, cache), "1");
    writeCache("c", 10_000, "3", cache);
    assert.equal(readCache("b", 1, cache), null);
    assert.equal(readCache("a", 1, cache), "1");
    assert.equal(cacheableLookup("swap-chains", new URLSearchParams()), true);
    assert.equal(cacheableLookup("swap-price", new URLSearchParams({ chainId: "99901" })), true);
    assert.equal(cacheableLookup("swap-price", new URLSearchParams({ taker: WALLET })), false);
    assert.equal(cacheableLookup("swap-quote", new URLSearchParams()), false);
    assert.equal(cacheableLookup("cross-quotes", new URLSearchParams()), false);
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < GLOBAL_RATE_LIMIT; i += 1) takeRateLimit("global", 10, buckets, GLOBAL_RATE_LIMIT);
    assert.equal(takeRateLimit("global", 10, buckets, GLOBAL_RATE_LIMIT).ok, false);
    const same = originAllowed(
      new Request("https://polysium.app/api/zerox", { headers: { origin: "https://polysium.app", host: "polysium.app" } }),
    );
    assert.equal(same.ok, true);
    const foreign = originAllowed(
      new Request("https://polysium.app/api/zerox", { headers: { origin: "https://evil.example", host: "polysium.app" } }),
    );
    assert.equal(foreign.ok, false);
  });
});
