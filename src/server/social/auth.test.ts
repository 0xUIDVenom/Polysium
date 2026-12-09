import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  NONCE_MS,
  buildSignInMessage,
  parseSignInMessage,
  preSessionCookie,
  sessionCookie,
  signInBindingError,
  siweDomains,
} from "./auth.ts";
import type { ChainSource } from "./chain.ts";
import { createSocialApp } from "./http.ts";
import { createMemoryRepo } from "./repo.ts";

const CSRF = { "content-type": "application/json", "x-polysium-csrf": "1" };

const chain: ChainSource = {
  async snapshot() {
    return { blockNumber: 10n, prices: [0.42, 0.58], names: ["Yes", "No"], status: "open" };
  },
  async book() {
    return { blockNumber: 10n, indexed: true, trades: [], redeems: [], markets: [] };
  },
};

function preCookie(response: Response) {
  const value = response.headers.get("set-cookie")?.match(/polysium_pre=([^;]+)/)?.[1] ?? "";
  return `polysium_pre=${value}`;
}

function call(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {},
) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (!headers.has("origin")) headers.set("origin", "http://localhost");
  return new Request(`http://localhost${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body == null ? undefined : JSON.stringify(init.body),
  });
}

describe("wallet session", () => {
  it("builds an EIP-4361 sign-in message for the request host", async () => {
    const message = buildSignInMessage({
      domain: "polysium.app",
      address: "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd",
      uri: "https://polysium.app",
      nonce: "a".repeat(32),
      issuedAt: "2026-12-09T00:00:00.000Z",
      expirationTime: "2026-12-09T00:10:00.000Z",
    });
    assert.equal(
      message,
      [
        "polysium.app wants you to sign in with your Ethereum account:",
        "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd",
        "",
        "Sign in to Polysium.",
        "",
        "URI: https://polysium.app",
        "Version: 1",
        "Chain ID: 99901",
        `Nonce: ${"a".repeat(32)}`,
        "Issued At: 2026-12-09T00:00:00.000Z",
        "Expiration Time: 2026-12-09T00:10:00.000Z",
      ].join("\n"),
    );
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain,
      env: { VERCEL: "1" } as NodeJS.ProcessEnv,
    });
    const account = privateKeyToAccount(generatePrivateKey());
    const issuedRes = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: {
          ...CSRF,
          "x-forwarded-host": "polysium.app",
          "x-forwarded-proto": "https",
          origin: "https://polysium.app",
        },
        body: { address: account.address },
      }),
    );
    const issued = (await issuedRes.json()) as { message: string };
    assert.match(issued.message, /^polysium\.app wants you to sign in/m);
    assert.match(issued.message, /^URI: https:\/\/polysium\.app$/m);
    const signature = await account.signMessage({ message: issued.message });
    const phished = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: {
          ...CSRF,
          "x-forwarded-host": "polysium.app",
          "x-forwarded-proto": "https",
          origin: "https://phish.example",
        },
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.notEqual(phished.status, 200);
    const missingOrigin = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: {
          ...CSRF,
          "x-forwarded-host": "polysium.app",
          "x-forwarded-proto": "https",
          origin: "",
        },
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.equal(missingOrigin.status, 401);
    const verified = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: {
          ...CSRF,
          "x-forwarded-host": "polysium.app",
          "x-forwarded-proto": "https",
          origin: "https://polysium.app",
        },
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.equal(verified.status, 200);
  });

  it("sets an httpOnly session cookie and rejects a replayed nonce", async () => {
    let clock = 1_700_000_000_000;
    const app = createSocialApp({ now: () => clock, repo: createMemoryRepo(), chain });
    const account = privateKeyToAccount(generatePrivateKey());
    const issuedRes = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: { address: account.address },
      }),
    );
    assert.equal(issuedRes.status, 200);
    const issuedCookie = issuedRes.headers.get("set-cookie") ?? "";
    assert.match(issuedCookie, /HttpOnly/);
    assert.match(issuedCookie, /SameSite=Strict/);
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
    assert.equal(verified.status, 200);
    const setCookie = verified.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /polysium_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const token = setCookie.match(/polysium_session=([^;]+)/)?.[1];
    const session = await app.handle(
      call("/api/social/auth/session", { cookie: `polysium_session=${token}` }),
    );
    const sessionBody = (await session.json()) as { address: string };
    assert.equal(sessionBody.address, account.address.toLowerCase());

    const replay = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.equal(replay.status, 401);

    const wrong = privateKeyToAccount(generatePrivateKey());
    const wrongSig = await wrong.signMessage({ message: issued.message });
    const fresh = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: { address: account.address },
      }),
    );
    const freshBody = (await fresh.json()) as { message: string };
    const mismatched = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(fresh),
        body: { message: freshBody.message, signature: wrongSig },
      }),
    );
    assert.equal(mismatched.status, 401);

    clock += NONCE_MS + 1;
    const staleIssued = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: { address: account.address },
      }),
    );
    const staleBody = (await staleIssued.json()) as { message: string };
    clock += NONCE_MS + 5;
    const staleSig = await account.signMessage({ message: staleBody.message });
    const expired = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(staleIssued),
        body: { message: staleBody.message, signature: staleSig },
      }),
    );
    assert.equal(expired.status, 401);
  });

  it("rejects mutations without the CSRF header", async () => {
    const app = createSocialApp({ repo: createMemoryRepo(), chain });
    const account = privateKeyToAccount(generatePrivateKey());
    const denied = await app.handle(
      call("/api/social/auth/nonce", { method: "POST", body: { address: account.address } }),
    );
    assert.equal(denied.status, 403);
  });

  it("hides a comment only for a signature from the owner", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const author = privateKeyToAccount(generatePrivateKey());
    const repo = createMemoryRepo();
    const app = createSocialApp({ owner: owner.address, repo, chain });

    async function signIn(account: ReturnType<typeof privateKeyToAccount>) {
      const issuedRes = await app.handle(
        call("/api/social/auth/nonce", {
          method: "POST",
          headers: CSRF,
          body: { address: account.address },
        }),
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

    const cookie = await signIn(author);
    const posted = await app.handle(
      call("/api/social/comments", {
        method: "POST",
        headers: CSRF,
        cookie,
        body: { marketKey: "hype-ge-60-dec22", body: "Still in" },
      }),
    );
    const postedBody = (await posted.json()) as { comment: { id: string } };
    assert.equal(posted.status, 201);

    const stranger = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: {
          address: author.address,
          purpose: "hide",
          kind: "comment",
          id: postedBody.comment.id,
        },
      }),
    );
    assert.equal(stranger.status, 403);

    const hideNonce = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: {
          address: owner.address,
          purpose: "hide",
          kind: "comment",
          id: postedBody.comment.id,
        },
      }),
    );
    const hideBody = (await hideNonce.json()) as { message: string };
    const signature = await owner.signMessage({ message: hideBody.message });
    const hidden = await app.handle(
      call("/api/social/admin/hide", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(hideNonce),
        body: { message: hideBody.message, signature },
      }),
    );
    assert.equal(hidden.status, 200);
    const listed = await app.handle(call("/api/social/comments?marketKey=hype-ge-60-dec22"));
    const listBody = (await listed.json()) as { comments: unknown[] };
    assert.equal(listBody.comments.length, 0);

    const again = await app.handle(
      call("/api/social/admin/hide", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(hideNonce),
        body: { message: hideBody.message, signature },
      }),
    );
    assert.equal(again.status, 401);
  });

  it("rejects a relayed signature that does not bring the pre-session cookie", async () => {
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain,
      env: { VERCEL: "1" } as NodeJS.ProcessEnv,
    });
    const account = privateKeyToAccount(generatePrivateKey());
    const issuedRes = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: { ...CSRF, "x-real-ip": "203.0.113.4" },
        body: { address: account.address },
      }),
    );
    const issued = (await issuedRes.json()) as { message: string };
    const signature = await account.signMessage({ message: issued.message });
    const relayed = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: { ...CSRF, "x-real-ip": "198.51.100.8" },
        body: { message: issued.message, signature },
      }),
    );
    assert.equal(relayed.status, 401);
    const same = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: { ...CSRF, "x-real-ip": "198.51.100.8" },
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.equal(same.status, 200);
    assert.match(preSessionCookie("abc", 60, true), /Secure/);
    assert.match(preSessionCookie("abc", 60, true), /SameSite=Strict/);
  });

  it("keeps the nonce when the signature is wrong", async () => {
    const app = createSocialApp({ repo: createMemoryRepo(), chain });
    const account = privateKeyToAccount(generatePrivateKey());
    const issuedRes = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: { address: account.address },
      }),
    );
    const issued = (await issuedRes.json()) as { message: string };
    const wrong = await privateKeyToAccount(generatePrivateKey()).signMessage({
      message: issued.message,
    });
    const rejected = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature: wrong },
      }),
    );
    assert.equal(rejected.status, 401);
    const signature = await account.signMessage({ message: issued.message });
    const verified = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: CSRF,
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.equal(verified.status, 200);
  });

  it("accepts only one of three parallel verifies", async () => {
    const app = createSocialApp({ repo: createMemoryRepo(), chain });
    const account = privateKeyToAccount(generatePrivateKey());
    const issuedRes = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: CSRF,
        body: { address: account.address },
      }),
    );
    const issued = (await issuedRes.json()) as { message: string };
    const signature = await account.signMessage({ message: issued.message });
    const request = call("/api/social/auth/verify", {
      method: "POST",
      headers: CSRF,
      cookie: preCookie(issuedRes),
      body: { message: issued.message, signature },
    });
    const results = await Promise.all([
      app.handle(request.clone()),
      app.handle(request.clone()),
      app.handle(request.clone()),
    ]);
    assert.equal(results.filter((response) => response.status === 200).length, 1);
    assert.equal(results.filter((response) => response.status === 401).length, 2);
  });

  it("rejects a sign-in message bound to a different host", () => {
    const message = buildSignInMessage({
      domain: "evil.example",
      address: "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd",
      uri: "https://evil.example",
      nonce: "b".repeat(32),
      issuedAt: "2026-12-09T00:00:00.000Z",
      expirationTime: "2026-12-09T00:10:00.000Z",
    });
    const parsed = parseSignInMessage(message);
    assert.ok(parsed);
    const allowed = ["polysium.app", "www.polysium.app"];
    assert.equal(
      signInBindingError(
        parsed,
        "https://polysium.app",
        allowed,
        Date.parse("2026-12-09T00:01:00.000Z"),
      ),
      "Sign-in was issued for a different site.",
    );
    assert.equal(
      signInBindingError(
        parsed,
        "https://evil.example",
        ["evil.example"],
        Date.parse("2026-12-09T00:01:00.000Z"),
      ),
      null,
    );
  });

  it("rejects a relayed nonce that forges the Host header", async () => {
    const app = createSocialApp({
      repo: createMemoryRepo(),
      chain,
      mode: "memory",
      env: { VERCEL: "1", VERCEL_ENV: "production" } as NodeJS.ProcessEnv,
    });
    assert.deepEqual(siweDomains({ VERCEL_ENV: "production" } as NodeJS.ProcessEnv), [
      "polysium.app",
      "www.polysium.app",
    ]);
    assert.deepEqual(siweDomains({ NODE_ENV: "production" } as NodeJS.ProcessEnv), [
      "polysium.app",
      "www.polysium.app",
    ]);
    const account = privateKeyToAccount(generatePrivateKey());
    const relayed = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: {
          ...CSRF,
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "https",
          origin: "https://evil.example",
        },
        body: { address: account.address },
      }),
    );
    assert.ok(relayed.status >= 400 && relayed.status < 500);
    const relayedBody = (await relayed.json()) as { message?: string };
    assert.equal(relayedBody.message, undefined);

    const issuedRes = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: {
          ...CSRF,
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "https",
          origin: "https://polysium.app",
        },
        body: { address: account.address },
      }),
    );
    assert.equal(issuedRes.status, 200);
    assert.match(issuedRes.headers.get("set-cookie") ?? "", /Secure/);
    const issued = (await issuedRes.json()) as { message: string };
    assert.match(issued.message, /^polysium\.app wants you to sign in/m);
    assert.match(issued.message, /^URI: https:\/\/polysium\.app$/m);
    assert.doesNotMatch(issued.message, /evil\.example/);

    const plain = await app.handle(
      call("/api/social/auth/nonce", {
        method: "POST",
        headers: { ...CSRF, origin: "http://polysium.app" },
        body: { address: account.address },
      }),
    );
    assert.ok(plain.status >= 400 && plain.status < 500);
    const signature = await account.signMessage({ message: issued.message });
    const downgraded = await app.handle(
      call("/api/social/auth/verify", {
        method: "POST",
        headers: { ...CSRF, origin: "http://polysium.app" },
        cookie: preCookie(issuedRes),
        body: { message: issued.message, signature },
      }),
    );
    assert.ok(downgraded.status >= 400 && downgraded.status < 500);
  });

  it("keeps the session cookie httpOnly even when the flag helper is called directly", () => {
    assert.match(sessionCookie("abc", 10, false), /HttpOnly/);
    assert.doesNotMatch(sessionCookie("abc", 10, false), /Secure/);
    assert.match(sessionCookie("abc", 10, true), /Secure/);
  });
});
