import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RATE_LIMIT, ZEROX_ORIGIN } from "./zerox-proxy.ts";
import { proxyZeroEx, type ZeroExDeps } from "./zerox.server.ts";

const KEY = "test-zerox-key";

function deps(fetchImpl: typeof fetch, extra: Partial<ZeroExDeps> = {}): ZeroExDeps {
  return {
    apiKey: KEY,
    fetchImpl,
    buckets: new Map(),
    cache: new Map(),
    now: () => 1_000_000,
    ...extra,
  };
}

describe("proxyZeroEx", () => {
  it("returns a clear error and does not call 0x when the key is missing", async () => {
    let called = 0;
    const response = await proxyZeroEx(
      new Request("https://polysium.app/api/zerox?endpoint=swap-chains"),
      {
        apiKey: "",
        fetchImpl: async () => {
          called += 1;
          return new Response("{}", { status: 200 });
        },
        buckets: new Map(),
        cache: new Map(),
      },
    );
    assert.equal(called, 0);
    assert.equal(response.status, 503);
    const body = (await response.json()) as { error?: string };
    assert.equal(body.error, "ZEROX_API_KEY is not set on the server.");
    assert.equal(JSON.stringify(body).includes(KEY), false);
  });

  it("forwards price and quote calls with 0x-api-key and 0x-version v2", async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      seen.push({ url: String(input), init });
      return new Response(
        JSON.stringify({ chains: [{ chainId: 99901, chainName: "Elysium" }], zid: "0xabc" }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    };
    const bag = deps(fetchImpl);
    const first = await proxyZeroEx(
      new Request("https://polysium.app/api/zerox?endpoint=swap-chains"),
      bag,
    );
    assert.equal(first.status, 200);
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.url, `${ZEROX_ORIGIN}/swap/chains`);
    assert.equal(seen[0]?.url.includes(KEY), false);
    assert.equal(seen[0]?.init?.redirect, "manual");
    const headers = new Headers(seen[0]?.init?.headers);
    assert.equal(headers.get("0x-api-key"), KEY);
    assert.equal(headers.get("0x-version"), "v2");
    const echoed = JSON.stringify(await first.clone().json());
    assert.equal(echoed.includes(KEY), false);

    const second = await proxyZeroEx(
      new Request("https://polysium.app/api/zerox?endpoint=swap-chains"),
      bag,
    );
    assert.equal(second.status, 200);
    assert.equal(seen.length, 1);
    const cached = (await second.json()) as { chains?: { chainId: number }[] };
    assert.equal(cached.chains?.[0]?.chainId, 99901);
  });

  it("drops an upstream body that echoes the key and rate-limits an IP", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ leak: KEY }), { status: 200 });
    const leaked = await proxyZeroEx(
      new Request("https://polysium.app/api/zerox?endpoint=swap-chains"),
      deps(fetchImpl),
    );
    assert.equal(leaked.status, 502);
    const body = await leaked.text();
    assert.equal(body.includes(KEY), false);

    const buckets = new Map<string, number[]>([
      ["203.0.113.8", Array.from({ length: RATE_LIMIT }, () => 1_000_000)],
    ]);
    let called = 0;
    const limited = await proxyZeroEx(
      new Request("https://polysium.app/api/zerox?endpoint=swap-chains", {
        headers: { "x-real-ip": "203.0.113.8", "x-forwarded-for": "1.1.1.1" },
      }),
      {
        ...deps(async () => {
          called += 1;
          return new Response("{}", { status: 200 });
        }),
        buckets,
      },
    );
    assert.equal(called, 0);
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get("retry-after"));
  });

  it("does not call 0x for a chain or parameter outside the whitelist", async () => {
    let called = 0;
    const response = await proxyZeroEx(
      new Request(
        "https://polysium.app/api/zerox?endpoint=cross-quotes&originChain=8453&destinationChain=42161&sellToken=0x2222222222222222222222222222222222222222&buyToken=0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65&sellAmount=1&originAddress=0x1111111111111111111111111111111111111111&sortQuotesBy=price",
      ),
      deps(async () => {
        called += 1;
        return new Response("{}", { status: 200 });
      }),
    );
    assert.equal(called, 0);
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: string };
    assert.match(body.error ?? "", /99901/);
  });

  it("refuses a cross-site origin and does not cache a taker-bound quote", async () => {
    let called = 0;
    const fetchImpl: typeof fetch = async () => {
      called += 1;
      return new Response(JSON.stringify({ liquidityAvailable: false, zid: "0x1" }), { status: 200 });
    };
    const cross = await proxyZeroEx(
      new Request("https://polysium.app/api/zerox?endpoint=swap-chains", {
        headers: { origin: "https://evil.example", host: "polysium.app" },
      }),
      deps(fetchImpl),
    );
    assert.equal(cross.status, 403);
    assert.equal(called, 0);

    const quoteUrl =
      "https://polysium.app/api/zerox?endpoint=swap-quote&chainId=99901&buyToken=0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65&sellToken=0x2222222222222222222222222222222222222222&sellAmount=1000000&taker=0x1111111111111111111111111111111111111111";
    const bag = deps(fetchImpl);
    await proxyZeroEx(new Request(quoteUrl, { headers: { host: "polysium.app" } }), bag);
    await proxyZeroEx(new Request(quoteUrl, { headers: { host: "polysium.app" } }), bag);
    assert.equal(called, 2);

    const globals = new Map<string, number[]>([["global", Array.from({ length: 300 }, () => 1_000_000)]]);
    const busy = await proxyZeroEx(new Request("https://polysium.app/api/zerox?endpoint=swap-chains"), {
      ...deps(fetchImpl),
      globalBuckets: globals,
    });
    assert.equal(busy.status, 429);
  });
});
