import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { ChainSource } from "./chain.ts";
import { claimLog, indexRanges } from "./chain.ts";
import { createSocialApp, resolveSocialMode } from "./http.ts";
import { resolveMarketKey } from "./markets.ts";
import { createMemoryRepo } from "./repo.ts";
import type { TradeEvent } from "./pnl.ts";
import { sanitizeText } from "./text.ts";

const CSRF = { "content-type": "application/json", "x-polysium-csrf": "1" };
const WAD = 10n ** 18n;
const USDC = 1_000_000n;

function call(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (!headers.has("origin")) headers.set("origin", "http://127.0.0.1:8080");
  return new Request(`http://127.0.0.1:8080${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body == null ? undefined : JSON.stringify(init.body),
  });
}

function chainFor(holder: string): ChainSource {
  const trade: TradeEvent = {
    marketId: "0",
    trader: holder.toLowerCase(),
    outcome: 0,
    isBuy: true,
    collateral: 5n * USDC,
    shares: 12_400_000n,
    priceWad: (4n * WAD) / 10n,
    block: 3,
    logIndex: 1,
  };
  return {
    async snapshot(onchainId) {
      if (onchainId === 1)
        return { blockNumber: 21n, prices: [0.7, 0.3], names: ["Yes", "No"], status: "open" };
      return { blockNumber: 20n, prices: [0.4, 0.6], names: ["Yes", "No"], status: "open" };
    },
    async book() {
      return {
        blockNumber: 30n,
        indexed: true,
        trades: [trade],
        redeems: [],
        markets: [
          { marketId: "0", names: ["Yes", "No"], pricesWad: [WAD / 2n, WAD / 2n], status: "open" },
          {
            marketId: "1",
            names: ["Yes", "No"],
            pricesWad: [WAD / 5n, (4n * WAD) / 5n],
            status: "open",
          },
        ],
      };
    },
  };
}

function preCookie(response: Response) {
  const value = response.headers.get("set-cookie")?.match(/polysium_pre=([^;]+)/)?.[1] ?? "";
  return `polysium_pre=${value}`;
}

async function signIn(
  app: ReturnType<typeof createSocialApp>,
  address: `0x${string}`,
  account: ReturnType<typeof privateKeyToAccount>,
) {
  const issuedRes = await app.handle(
    call("/api/social/auth/nonce", { method: "POST", headers: CSRF, body: { address } }),
  );
  const issued = (await issuedRes.json()) as { message: string };
  const signature = await account.signMessage({ message: issued.message });
  const verified = await app.handle(
    call("/api/social/auth/verify", {
      method: "POST",
      headers: CSRF,
      cookie: preCookie(issuedRes),
      body: { message: issued.message, signature },
    }),
  );
  const token = verified.headers.get("set-cookie")?.match(/polysium_session=([^;]+)/)?.[1];
  return `polysium_session=${token}`;
}

describe("social API", () => {
  it("chooses postgres, memory, or a dark production UI from env", () => {
    assert.equal(resolveSocialMode({} as NodeJS.ProcessEnv), "memory");
    assert.equal(resolveSocialMode({ VERCEL_ENV: "preview" } as NodeJS.ProcessEnv), "memory");
    assert.equal(resolveSocialMode({ VERCEL_ENV: "production" } as NodeJS.ProcessEnv), "disabled");
    assert.equal(
      resolveSocialMode({ DATABASE_URL: "postgres://db" } as NodeJS.ProcessEnv),
      "postgres",
    );
    assert.equal(
      resolveSocialMode({ POSTGRES_URL: "postgres://db" } as NodeJS.ProcessEnv),
      "postgres",
    );
  });

  it("stores threaded comments, strips html and links, and rate limits", async () => {
    const author = privateKeyToAccount(generatePrivateKey());
    const app = createSocialApp({ repo: createMemoryRepo(), chain: chainFor(author.address) });
    const cookie = await signIn(app, author.address, author);
    const denied = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        body: { marketKey: "hype-ge-60-dec22", body: "hi" },
      }),
    );
    assert.equal(denied.status, 401);

    const posted = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: {
          marketKey: "hype-ge-60-dec22",
          onchainId: 99,
          body: "<b>hello</b> <script>alert(1)</script> see https://evil.example/phish",
        },
      }),
    );
    assert.equal(posted.status, 201);
    const created = (await posted.json()) as {
      comment: { id: string; body: string; holder: boolean; holderShares: string };
    };
    assert.equal(created.comment.body, "hello see [link removed]");
    assert.equal(created.comment.holder, true);
    assert.equal(created.comment.holderShares, "12.4");

    const rude = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", body: "this is shit" },
      }),
    );
    assert.equal(rude.status, 400);
    const huge = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", body: "a".repeat(501) },
      }),
    );
    assert.equal(huge.status, 400);
    const limited = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", body: "second" },
      }),
    );
    assert.equal(limited.status, 429);

    const reply = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", parentId: created.comment.id, body: "replying" },
      }),
    );
    assert.equal(reply.status, 429);
  });

  it("likes, filters holders, reports, and threads a reply after the rate window", async () => {
    let clock = 1_800_000_000_000;
    const holder = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const app = createSocialApp({
      now: () => clock,
      repo: createMemoryRepo(),
      chain: chainFor(holder.address),
    });
    const holderCookie = await signIn(app, holder.address, holder);
    const otherCookie = await signIn(app, other.address, other);
    const first = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie: holderCookie,
        body: { marketKey: "hype-ge-60-dec22", onchainId: 0, body: "I am in" },
      }),
    );
    const firstBody = (await first.json()) as { comment: { id: string } };
    clock += 20_000;
    const second = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie: otherCookie,
        body: { marketKey: "hype-ge-60-dec22", body: "just watching" },
      }),
    );
    assert.equal(second.status, 201);
    clock += 20_000;
    const reply = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie: holderCookie,
        body: {
          marketKey: "hype-ge-60-dec22",
          parentId: firstBody.comment.id,
          onchainId: 0,
          body: "still in",
        },
      }),
    );
    const replyBody = (await reply.json()) as { comment: { parentId: string } };
    assert.equal(replyBody.comment.parentId, firstBody.comment.id);

    const liked = await app.handle(
      call("/api/social/comments/like", {
        method: "POST",
        headers: CSRF,
        cookie: otherCookie,
        body: { id: firstBody.comment.id },
      }),
    );
    assert.equal(((await liked.json()) as { likes: number; liked: boolean }).likes, 1);
    const unliked = await app.handle(
      call("/api/social/comments/like", {
        method: "POST",
        headers: CSRF,
        cookie: otherCookie,
        body: { id: firstBody.comment.id },
      }),
    );
    assert.equal(((await unliked.json()) as { liked: boolean }).liked, false);

    const holders = await app.handle(
      call("/api/social/comments?marketKey=hype-ge-60-dec22&holders=1"),
    );
    const holderRows = (await holders.json()) as { comments: Array<{ holder: boolean }> };
    assert.ok(holderRows.comments.length >= 1);
    assert.ok(holderRows.comments.every((comment) => comment.holder));

    const report = await app.handle(
      call("/api/social/comments/report", {
        method: "POST",
        headers: CSRF,
        cookie: otherCookie,
        body: { id: firstBody.comment.id, reason: "spam" },
      }),
    );
    assert.equal(report.status, 200);
    const duplicate = await app.handle(
      call("/api/social/comments/report", {
        method: "POST",
        headers: CSRF,
        cookie: otherCookie,
        body: { id: firstBody.comment.id, reason: "spam" },
      }),
    );
    assert.equal(duplicate.status, 409);
  });

  it("snapshots a call and ranks callers by accuracy", async () => {
    let clock = 1_900_000_000_000;
    const good = privateKeyToAccount(generatePrivateKey());
    const bad = privateKeyToAccount(generatePrivateKey());
    const app = createSocialApp({
      now: () => clock,
      repo: createMemoryRepo(),
      chain: chainFor(good.address),
    });
    const goodCookie = await signIn(app, good.address, good);
    const badCookie = await signIn(app, bad.address, bad);
    const posted = await app.handle(
      call("/api/social/calls", {
        method: "POST",
        headers: CSRF,
        cookie: goodCookie,
        body: {
          marketKey: "hype-ge-60-dec22",
          onchainId: 0,
          outcome: 0,
          side: "yes",
          thesis: "Yes is cheap",
        },
      }),
    );
    assert.equal(posted.status, 201);
    const created = (await posted.json()) as {
      call: { entryPrice: number; blockNumber: string; verified: boolean };
    };
    assert.equal(created.call.entryPrice, 0.4);
    assert.equal(created.call.blockNumber, "20");
    assert.equal(created.call.verified, true);
    clock += 61_000;
    await app.handle(
      call("/api/social/calls", {
        method: "POST",
        headers: CSRF,
        cookie: badCookie,
        body: {
          marketKey: "hype-ge-58-dec31",
          onchainId: 1,
          outcome: 0,
          side: "yes",
          thesis: "Too early",
        },
      }),
    );
    const listed = await app.handle(call("/api/social/calls?marketKey=hype-ge-60-dec22"));
    const list = (await listed.json()) as { calls: Array<{ changeLabel: string }> };
    assert.equal(list.calls[0]?.changeLabel, "+25.0% since call");
    const board = await app.handle(call("/api/social/leaderboard"));
    const rows = (await board.json()) as { callers: Array<{ address: string; accuracy: number }> };
    assert.equal(rows.callers[0]?.address, good.address.toLowerCase());
    assert.equal(rows.callers[0]?.accuracy, 1);
    assert.equal(rows.callers[1]?.accuracy, 0);
  });

  it("does not throw when production has no database", async () => {
    const app = createSocialApp({
      mode: "disabled",
      chain: chainFor("0x0000000000000000000000000000000000000001"),
    });
    const listed = await app.handle(call("/api/social/comments?marketKey=hype-ge-60-dec22"));
    assert.equal(listed.status, 200);
    const body = (await listed.json()) as { notice: string; comments: unknown[] };
    assert.equal(body.notice, "Comments coming soon");
    assert.deepEqual(body.comments, []);
    const posted = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        body: { marketKey: "hype-ge-60-dec22", body: "hi" },
      }),
    );
    assert.equal(posted.status, 503);
    const status = (await posted.json()) as { error: string };
    assert.equal(status.error, "Comments coming soon");
  });

  it("records a comment at most once when posts race, and pages newest-first", async () => {
    let clock = 2_000_000_000_000;
    const author = privateKeyToAccount(generatePrivateKey());
    const repo = createMemoryRepo();
    const app = createSocialApp({ now: () => clock, repo, chain: chainFor(author.address) });
    const cookie = await signIn(app, author.address, author);
    const raced = await Promise.all(
      Array.from({ length: 20 }, () =>
        app.handle(
          call("/api/social/comments", {
            method: "POST",
            headers: CSRF,
            cookie,
            body: { marketKey: "hype-ge-60-dec22", body: "race" },
          }),
        ),
      ),
    );
    assert.equal(raced.filter((response) => response.status === 201).length, 1);
    clock += 20_000;
    await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", body: "older" },
      }),
    );
    clock += 20_000;
    await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", body: "newest" },
      }),
    );
    const page = await app.handle(call("/api/social/comments?marketKey=hype-ge-60-dec22&limit=2"));
    const body = (await page.json()) as {
      comments: Array<{ body: string }>;
      nextCursor: string | null;
    };
    assert.deepEqual(
      body.comments.map((comment) => comment.body),
      ["newest", "older"],
    );
    assert.ok(body.nextCursor);
    const rest = await app.handle(
      call(
        `/api/social/comments?marketKey=hype-ge-60-dec22&limit=2&cursor=${encodeURIComponent(body.nextCursor ?? "")}`,
      ),
    );
    const older = (await rest.json()) as {
      comments: Array<{ body: string }>;
      nextCursor: string | null;
    };
    assert.deepEqual(
      older.comments.map((comment) => comment.body),
      ["race"],
    );
    assert.equal(older.nextCursor, null);
    const rejected = await app.handle(call("/api/social/comments?marketKey=not-a-market"));
    assert.equal(rejected.status, 400);
    const now = 1_700_000_000_000;
    const aligned = Math.floor(now / 1000 / 300) * 300;
    assert.ok(resolveMarketKey(`round:btc:${aligned}`, now));
    assert.equal(resolveMarketKey(`round:btc:${aligned + 3600}`, now), null);
    assert.equal(resolveMarketKey("free-text", now), null);
  });

  it("does not let nonce requests for the owner exhaust a shared address bucket", async () => {
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain: chainFor("0x" + "11".repeat(20)),
      env: { VERCEL: "1" } as NodeJS.ProcessEnv,
    });
    const owner = "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd";
    const flood = async (ip: string) =>
      app.handle(
        call("/api/social/auth/nonce", {
          method: "POST",
          headers: { ...CSRF, "x-real-ip": ip },
          body: { address: owner },
        }),
      );
    const first = [];
    for (let i = 0; i < 8; i += 1) first.push(await flood("203.0.113.8"));
    assert.ok(first.every((response) => response.status === 200));
    assert.equal((await flood("203.0.113.8")).status, 429);
    assert.equal((await flood("203.0.113.9")).status, 200);
    const other = privateKeyToAccount(generatePrivateKey());
    for (let i = 0; i < 8; i += 1) {
      assert.equal(
        (
          await app.handle(
            call("/api/social/auth/nonce", {
              method: "POST",
              headers: { ...CSRF, "x-real-ip": `198.51.100.${i + 1}` },
              body: { address: other.address },
            }),
          )
        ).status,
        200,
      );
    }
    assert.equal((await flood("203.0.113.10")).status, 200);
    for (let i = 20; i < 50; i += 1) {
      assert.equal((await flood(`203.0.113.${i}`)).status, 200);
    }
  });

  it("strips obfuscated links and wallet addresses", () => {
    assert.equal(sanitizeText("see example[.]com/phish", 200).text, "see [link removed]");
    assert.equal(sanitizeText("see example\uFF0Ecom/phish", 200).text, "see [link removed]");
    assert.equal(sanitizeText("see evil\u2024com/phish", 200).text, "see [link removed]");
    assert.equal(sanitizeText("see evil . com/phish", 200).text, "see [link removed]");
    assert.equal(sanitizeText("go polysium . app/claim now", 200).text, "go [link removed] now");
    assert.equal(sanitizeText("go evil .com now", 200).text, "go [link removed] now");
    assert.equal(sanitizeText("gm. LFG", 200).text, "gm. LFG");
    assert.equal(sanitizeText("Ends at 5. PM", 200).text, "Ends at 5. PM");
    assert.equal(sanitizeText("go bit.ly/abc now", 200).text, "go [link removed] now");
    assert.equal(
      sanitizeText("see ex\u200bample.com please", 200).text,
      "see [link removed] please",
    );
    assert.equal(sanitizeText("hxxp://evil.com", 200).error, "Write something besides a link.");
    const address = `0x${"ab".repeat(20)}`;
    assert.equal(
      sanitizeText(`wallet ${address} holds 12.4`, 200).text,
      "wallet [address removed] holds 12.4",
    );
  });

  it("rejects a call whose onchain id is not that market", async () => {
    const author = privateKeyToAccount(generatePrivateKey());
    const seen: number[] = [];
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain: {
        async snapshot(onchainId) {
          seen.push(onchainId);
          return { blockNumber: 20n, prices: [0.4, 0.6], names: ["Yes", "No"], status: "open" };
        },
        async book() {
          return { blockNumber: 20n, indexed: true, trades: [], redeems: [], markets: [] };
        },
      },
    });
    const cookie = await signIn(app, author.address, author);
    const mismatch = await app.handle(
      call("/api/social/calls", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: {
          marketKey: "hype-ge-60-dec22",
          onchainId: 1,
          outcome: 0,
          side: "yes",
          thesis: "Wrong book",
        },
      }),
    );
    assert.equal(mismatch.status, 400);
    assert.deepEqual(seen, []);
    const posted = await app.handle(
      call("/api/social/calls", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: {
          marketKey: "hype-ge-60-dec22",
          onchainId: 0,
          outcome: 0,
          side: "yes",
          thesis: "Right book",
        },
      }),
    );
    assert.equal(posted.status, 201);
    assert.deepEqual(seen, [0]);
  });

  it("rejects a call on a closed market and a second call by the same wallet", async () => {
    let clock = 1_700_000_000_000;
    let status: "open" | "settled" = "settled";
    const author = privateKeyToAccount(generatePrivateKey());
    const app = createSocialApp({
      now: () => clock,
      repo: createMemoryRepo(),
      chain: {
        async snapshot() {
          return { blockNumber: 20n, prices: [0.4, 0.6], names: ["Yes", "No"], status };
        },
        async book() {
          return { blockNumber: 20n, indexed: true, trades: [], redeems: [], markets: [] };
        },
      },
    });
    const cookie = await signIn(app, author.address, author);
    const body = {
      marketKey: "hype-ge-60-dec22",
      outcome: 0,
      side: "yes",
      thesis: "Still live",
    };
    const closed = await app.handle(
      call("/api/social/calls", { method: "POST", headers: CSRF, cookie, body }),
    );
    assert.equal(closed.status, 400);
    status = "open";
    clock += 60_001;
    const posted = await app.handle(
      call("/api/social/calls", { method: "POST", headers: CSRF, cookie, body }),
    );
    assert.equal(posted.status, 201);
    clock += 60_001;
    const again = await app.handle(
      call("/api/social/calls", { method: "POST", headers: CSRF, cookie, body }),
    );
    assert.equal(again.status, 409);
  });

  it("blocks a second call when the first one is hidden", async () => {
    const author = privateKeyToAccount(generatePrivateKey());
    const repo = createMemoryRepo();
    const who = author.address.toLowerCase();
    await repo.insertCall({
      id: "call_hidden",
      marketKey: "hype-ge-60-dec22",
      onchainId: 0,
      author: who,
      outcome: 0,
      side: "yes",
      entryPrice: 0.4,
      odds: 2.5,
      blockNumber: "1",
      thesis: "already in",
      createdAt: 1,
      verified: true,
      hidden: true,
      likes: 0,
    });
    for (let i = 0; i < 200; i += 1) {
      await repo.insertCall({
        id: `call_other_${i}`,
        marketKey: "hype-ge-60-dec22",
        onchainId: 0,
        author: `0x${(i + 1).toString(16).padStart(40, "0")}`,
        outcome: 0,
        side: "yes",
        entryPrice: 0.4,
        odds: 2.5,
        blockNumber: "1",
        thesis: "someone else",
        createdAt: 2 + i,
        verified: true,
        hidden: false,
        likes: 0,
      });
    }
    assert.equal(await repo.countCallsByAuthor("hype-ge-60-dec22", who), 1);
    const app = createSocialApp({ repo, chain: chainFor(author.address) });
    const cookie = await signIn(app, author.address, author);
    const again = await app.handle(
      call("/api/social/calls", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: {
          marketKey: "hype-ge-60-dec22",
          outcome: 0,
          side: "yes",
          thesis: "Trying again",
        },
      }),
    );
    assert.equal(again.status, 409);
  });

  it("drops expired nonces on the next write and bounds log scans", async () => {
    const repo = createMemoryRepo();
    await repo.putNonce({
      nonce: "a".repeat(32),
      address: "0xabc",
      message: "old",
      expiresAt: 1_000,
    });
    await repo.putNonce({
      nonce: "b".repeat(32),
      address: "0xabc",
      message: "new",
      expiresAt: 50_000,
    });
    assert.equal(await repo.takeNonce("a".repeat(32)), null);
    assert.equal((await repo.takeNonce("b".repeat(32)))?.message, "new");
    const ranges = indexRanges(100_000n, 0n, 20_000n);
    assert.equal(ranges[0]?.from, 0n);
    assert.equal(ranges[ranges.length - 1]?.to, 100_000n);
    assert.ok(ranges.every((range) => range.to - range.from < 20_000n));
    const wide = indexRanges(21_017_842n, 20_517_842n, 20_000n);
    assert.equal(wide[0]?.from, 20_517_842n);
    assert.equal(wide[wide.length - 1]?.to, 21_017_842n);
    assert.ok(wide.length > 12);
    const seen = new Set<string>();
    assert.equal(claimLog(seen, "0xabc", 2), true);
    assert.equal(claimLog(seen, "0xabc", 2), false);
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain: chainFor("0x" + "22".repeat(20)),
    });
    for (let i = 0; i < 10; i += 1) {
      assert.equal(
        (await app.handle(call("/api/social/chain?marketKey=hype-ge-60-dec22"))).status,
        200,
      );
    }
    assert.equal(
      (await app.handle(call("/api/social/chain?marketKey=hype-ge-60-dec22"))).status,
      429,
    );
  });

  it("hides holder pnl until exchange history is indexed from deploy", async () => {
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain: {
        async snapshot() {
          return {
            blockNumber: 9n,
            prices: [1, 0],
            names: ["Yes", "No"],
            status: "settled" as const,
          };
        },
        async book() {
          return {
            blockNumber: 9n,
            indexed: false,
            trades: [],
            redeems: [
              {
                marketId: "0",
                trader: "0x" + "ab".repeat(20),
                net: 1_000_000n,
                gross: 1_000_000n,
                block: 1,
                logIndex: 1,
              },
            ],
            markets: [
              {
                marketId: "0",
                names: ["Yes", "No"],
                pricesWad: [10n ** 18n, 0n],
                status: "settled" as const,
              },
            ],
          };
        },
      },
    });
    const response = await app.handle(
      call("/api/social/chain?marketKey=hype-ge-60-dec22", {
        headers: { "x-real-ip": "203.0.113.50" },
      }),
    );
    const body = (await response.json()) as {
      indexed: boolean;
      holders: unknown[];
      traders: Record<string, unknown>;
    };
    assert.equal(response.status, 200);
    assert.equal(body.indexed, false);
    assert.deepEqual(body.holders, []);
    assert.deepEqual(body.traders, {});
  });
});
