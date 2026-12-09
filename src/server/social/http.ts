import { getAddress, isAddress } from "viem";
import {
  CHAIN_ID,
  NONCE_MS,
  OWNER,
  SESSION_COOKIE,
  SESSION_MS,
  buildAdminMessage,
  buildSignInMessage,
  clientIp,
  PRESESSION_COOKIE,
  explorerAddress,
  hashToken,
  newId,
  newNonce,
  newSessionToken,
  parseAdminMessage,
  parseSignInMessage,
  preSessionCookie,
  readCookie,
  sameAddress,
  sessionCookie,
  signInBindingError,
  signatureMatches,
} from "./auth.ts";
import { createRpcChain, type ChainSource } from "./chain.ts";
import {
  buildBooks,
  formatShares,
  formatSignedUsd,
  primaryPosition,
  rawToNumber,
  type TraderBook,
} from "./pnl.ts";
import { decodeCursor, resolveMarketKey } from "./markets.ts";
import { getPostgresRepo } from "./postgres.ts";
import { createMemoryRepo, getMemoryRepo } from "./repo.ts";
import { cleanKey, sanitizeText } from "./text.ts";
import type { CallRow, CommentRow, Side, SocialRepo } from "./types.ts";

export type SocialMode = "postgres" | "memory" | "disabled";

export const COMMENT_MAX = 500;
export const THESIS_MAX = 280;

export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.POSTGRES_URL || env.DATABASE_URL || "").trim();
}

/** Postgres when a URL is set. Memory in dev and preview. Production without a URL stays dark. */
export function resolveSocialMode(env: NodeJS.ProcessEnv = process.env): SocialMode {
  if (databaseUrl(env)) return "postgres";
  if (env.VERCEL_ENV === "production") return "disabled";
  return "memory";
}

type Deps = {
  mode?: SocialMode;
  repo?: SocialRepo;
  now?: () => number;
  owner?: string;
  chain?: ChainSource;
  env?: NodeJS.ProcessEnv;
};

function json(status: number, body: unknown, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(body), { status, headers });
}

function socialPath(request: Request): string {
  const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  const marker = "/api/social";
  const at = path.indexOf(marker);
  if (at === -1) return path;
  return path.slice(at + marker.length) || "/";
}

function originOf(
  request: Request,
  env: NodeJS.ProcessEnv,
): { host: string; proto: string; origin: string } {
  const url = new URL(request.url);
  // Vercel overwrites x-forwarded-host and x-forwarded-proto with the public
  // host (polysium.app in production). Off Vercel those headers are spoofable,
  // so the SIWE domain is the Host header the request actually arrived on.
  const host = (
    env.VERCEL
      ? (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host)
      : (request.headers.get("host") ?? url.host)
  )
    .split(",")[0]
    .trim();
  const proto = (
    env.VERCEL
      ? (request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", ""))
      : url.protocol.replace(":", "")
  )
    .split(",")[0]
    .trim();
  return { host, proto, origin: `${proto}://${host}` };
}

function csrfOk(request: Request, env: NodeJS.ProcessEnv): boolean {
  if (request.headers.get("x-polysium-csrf") !== "1") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === originOf(request, env).host;
  } catch {
    return false;
  }
}

/** Verify requires Origin, and it must be the same host the SIWE message names. */
function originMatchesHost(request: Request, env: NodeJS.ProcessEnv): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === originOf(request, env).host;
  } catch {
    return false;
  }
}

async function readJson(request: Request): Promise<Record<string, unknown> | Response> {
  const text = await request.text();
  if (text.length > 8_000) return json(413, { error: "Payload too large." });
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value))
      return json(400, { error: "Expected a JSON object." });
    return value as Record<string, unknown>;
  } catch {
    return json(400, { error: "Expected JSON." });
  }
}

function addressOf(value: unknown): string | null {
  if (typeof value !== "string" || !isAddress(value)) return null;
  return getAddress(value).toLowerCase();
}

function onchainOf(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return null;
  return n;
}

function sideOf(value: unknown): Side | null {
  if (value === "yes" || value === "no" || value === "up" || value === "down") return value;
  return null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function createSocialApp(deps: Deps = {}) {
  const env = deps.env ?? process.env;
  const mode = deps.mode ?? resolveSocialMode(env);
  const now = deps.now ?? Date.now;
  const owner = deps.owner ?? OWNER;
  let rpc: ChainSource | null = deps.chain ?? null;
  const chain = () => {
    rpc ??= createRpcChain();
    return rpc;
  };

  const fallbackLimits = createMemoryRepo();
  const store = async (): Promise<SocialRepo | null> => {
    if (mode === "disabled") return null;
    if (deps.repo) return deps.repo;
    if (mode === "memory") return getMemoryRepo();
    return getPostgresRepo(databaseUrl(env));
  };

  async function sessionAddress(request: Request): Promise<string | null> {
    const repo = await store();
    if (!repo) return null;
    const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
    if (!token) return null;
    const row = await repo.getSession(hashToken(token));
    if (!row || row.expiresAt <= now()) return null;
    return row.address.toLowerCase();
  }

  async function consume(
    repo: SocialRepo,
    action: string,
    subject: string,
    rules: Array<[number, number]>,
  ) {
    return repo.tryConsume(
      action,
      subject,
      rules.map(([windowMs, max]) => ({ windowMs, max })),
      now(),
    );
  }

  function comingSoon() {
    return json(503, { error: "Comments coming soon", mode: "disabled" });
  }

  async function holderSnapshot(onchainId: number | null, address: string) {
    if (onchainId == null)
      return {
        holder: false,
        holderSide: null as string | null,
        holderShares: null as string | null,
      };
    try {
      const book = await chain().book();
      if (book.indexed === false) return { holder: false, holderSide: null, holderShares: null };
      const books = buildBooks(book);
      const market = books
        .get(address.toLowerCase())
        ?.markets.find((item) => item.marketId === String(onchainId));
      const position = primaryPosition(market);
      if (!position || position.shares <= 0n)
        return { holder: false, holderSide: null, holderShares: null };
      return {
        holder: true,
        holderSide: position.label,
        holderShares: formatShares(position.shares),
      };
    } catch {
      return { holder: false, holderSide: null, holderShares: null };
    }
  }

  function publicComment(comment: CommentRow, liked: boolean) {
    return {
      id: comment.id,
      marketKey: comment.marketKey,
      author: comment.author,
      parentId: comment.parentId,
      body: comment.body,
      createdAt: comment.createdAt,
      likes: comment.likes,
      liked,
      holder: comment.holder,
      holderSide: comment.holderSide,
      holderShares: comment.holderShares,
    };
  }

  function attachCall(call: CallRow, mark: number | null) {
    const change =
      mark != null && call.entryPrice > 0 ? (mark - call.entryPrice) / call.entryPrice : null;
    const changePct = change == null ? null : Math.round(change * 1000) / 10;
    const changeLabel =
      changePct == null ? null : `${changePct > 0 ? "+" : ""}${changePct.toFixed(1)}% since call`;
    return {
      id: call.id,
      marketKey: call.marketKey,
      onchainId: call.onchainId,
      author: call.author,
      outcome: call.outcome,
      side: call.side,
      entryPrice: call.entryPrice,
      odds: call.odds,
      blockNumber: call.blockNumber,
      thesis: call.thesis,
      createdAt: call.createdAt,
      verified: call.verified,
      likes: call.likes,
      mark,
      changePct,
      changeLabel,
      explorer: explorerAddress(call.author),
    };
  }

  async function marksFor(calls: CallRow[]): Promise<Map<string, number[]>> {
    const ids = [
      ...new Set(calls.map((call) => call.onchainId).filter((id): id is number => id != null)),
    ];
    const marks = new Map<string, number[]>();
    if (!ids.length) return marks;
    try {
      const book = await chain().book();
      for (const market of book.markets) {
        marks.set(
          market.marketId,
          market.pricesWad.map((price) => Number(formatPrice(price))),
        );
      }
    } catch {
      return marks;
    }
    return marks;
  }

  async function handle(request: Request): Promise<Response> {
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204 });
      const path = socialPath(request);
      const url = new URL(request.url);
      if (request.method === "GET" && (path === "/" || path === "/status")) {
        return json(200, {
          mode,
          chainId: CHAIN_ID,
          notice: mode === "disabled" ? "Comments coming soon" : null,
        });
      }
      if (request.method !== "GET" && request.method !== "POST" && request.method !== "DELETE") {
        return json(405, { error: "Method not allowed." });
      }
      if (request.method !== "GET" && !csrfOk(request, env)) {
        return json(403, { error: "Request was rejected." });
      }

      if (request.method === "POST" && path === "/auth/nonce") return issueNonce(request);
      if (request.method === "POST" && path === "/auth/verify") return verify(request);
      if (request.method === "POST" && path === "/auth/logout") return logout(request);
      if (request.method === "GET" && path === "/auth/session") {
        return json(200, { address: await sessionAddress(request), mode });
      }
      if (request.method === "GET" && path === "/comments") return listComments(request, url);
      if (request.method === "POST" && path === "/comments") return postComment(request);
      if (request.method === "POST" && path === "/comments/like") return like(request);
      if (request.method === "POST" && path === "/comments/report") return report(request);
      if (request.method === "GET" && path === "/calls") return listCalls(request, url);
      if (request.method === "POST" && path === "/calls") return postCall(request);
      if (request.method === "GET" && path === "/leaderboard") return leaderboard(request);
      if (request.method === "GET" && path === "/chain") return chainView(request, url);
      if (request.method === "POST" && path === "/admin/hide") return hide(request);
      return json(404, { error: "Not found." });
    } catch (error) {
      console.error("[social]", error instanceof Error ? error.message : "error");
      return json(500, { error: "Something went wrong." });
    }
  }

  async function issueNonce(request: Request): Promise<Response> {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const address = addressOf(body.address);
    if (!address) return json(400, { error: "Connect a wallet." });
    const repo = await store();
    if (!repo) return comingSoon();
    const ip = clientIp(request, env);
    const ipCap = ip === "unknown" ? 3 : 8;
    if (!(await consume(repo, "nonce-ip", ip, [[10 * 60_000, ipCap]]))) {
      return json(429, { error: "Slow down and try again." });
    }
    // Owner sign-in and owner admin nonces are not in a shared bucket. Other
    // wallets still share a global cap. An attacker cannot fill the owner's quota.
    if (
      !sameAddress(address, owner) &&
      !(await consume(repo, "nonce-global", "all", [[60_000, 60]]))
    ) {
      return json(429, { error: "Slow down and try again." });
    }
    const nonce = newNonce();
    const where = originOf(request, env);
    const purpose = body.purpose === "hide" ? "hide" : "signin";
    let message: string;
    if (purpose === "hide") {
      if (!sameAddress(address, owner)) return json(403, { error: "Not allowed." });
      const kind = body.kind === "call" ? "call" : body.kind === "comment" ? "comment" : null;
      const id = str(body.id);
      if (!kind || !/^[a-z0-9_]+$/.test(id)) return json(400, { error: "Missing subject." });
      message = buildAdminMessage({ kind, id, hide: body.hide !== false, nonce });
    } else {
      const issuedMs = now();
      message = buildSignInMessage({
        domain: where.host,
        address: getAddress(address),
        uri: where.origin,
        nonce,
        issuedAt: new Date(issuedMs).toISOString(),
        expirationTime: new Date(issuedMs + NONCE_MS).toISOString(),
      });
    }
    const bind = newSessionToken();
    await repo.putNonce({
      nonce,
      address,
      message,
      expiresAt: now() + NONCE_MS,
      bindHash: hashToken(bind),
    });
    return json(
      200,
      { nonce, message },
      {
        "set-cookie": preSessionCookie(bind, Math.floor(NONCE_MS / 1000), where.proto === "https"),
      },
    );
  }

  async function verify(request: Request): Promise<Response> {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const message = str(body.message);
    const signature = str(body.signature);
    const parsed = parseSignInMessage(message);
    if (!parsed) return json(400, { error: "Sign the Polysium message." });
    const where = originOf(request, env);
    const binding = signInBindingError(parsed, where.host, now());
    if (binding) return json(401, { error: binding });
    if (!originMatchesHost(request, env)) {
      return json(401, { error: "Sign-in was issued for a different site." });
    }
    const repo = await store();
    if (!repo) return comingSoon();
    const nonce = await repo.getNonce(parsed.nonce);
    const presented = readCookie(request.headers.get("cookie"), PRESESSION_COOKIE);
    if (
      !nonce ||
      nonce.message !== message ||
      nonce.expiresAt <= now() ||
      !presented ||
      !nonce.bindHash ||
      hashToken(presented) !== nonce.bindHash
    ) {
      return json(401, { error: "That sign-in expired. Try again." });
    }
    if (!sameAddress(nonce.address, parsed.address))
      return json(401, { error: "Signature did not match this wallet." });
    const ok = await signatureMatches(parsed.address, message, signature);
    if (!ok) return json(401, { error: "Signature did not match this wallet." });
    const taken = await repo.takeNonce(parsed.nonce);
    if (!taken) return json(401, { error: "That sign-in expired. Try again." });
    const token = newSessionToken();
    const address = parsed.address.toLowerCase();
    await repo.putSession({ tokenHash: hashToken(token), address, expiresAt: now() + SESSION_MS });
    const secure = where.proto === "https";
    return json(
      200,
      { address },
      { "set-cookie": sessionCookie(token, Math.floor(SESSION_MS / 1000), secure) },
    );
  }

  async function logout(request: Request): Promise<Response> {
    const repo = await store();
    const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
    if (repo && token) await repo.deleteSession(hashToken(token));
    const secure = originOf(request, env).proto === "https";
    return json(200, { ok: true }, { "set-cookie": sessionCookie("", 0, secure) });
  }

  async function listComments(request: Request, url: URL): Promise<Response> {
    const marketKey = cleanKey(url.searchParams.get("marketKey") ?? "");
    if (!marketKey || !resolveMarketKey(marketKey, now()))
      return json(400, { error: "Unknown market." });
    if (mode === "disabled") {
      return json(200, { mode, notice: "Comments coming soon", comments: [], nextCursor: null });
    }
    const repo = await store();
    if (!repo)
      return json(200, { mode, notice: "Comments coming soon", comments: [], nextCursor: null });
    const rawCursor = url.searchParams.get("cursor") ?? "";
    const cursor = rawCursor ? decodeCursor(rawCursor) : null;
    if (rawCursor && !cursor) return json(400, { error: "Bad cursor." });
    const requested = Number(url.searchParams.get("limit") ?? 30);
    const limit = Number.isFinite(requested) ? requested : 30;
    const holdersOnly =
      url.searchParams.get("holders") === "1" || url.searchParams.get("sort") === "holders";
    const page = await repo.listComments(marketKey, { limit, cursor, holdersOnly });
    const author = await sessionAddress(request);
    const liked = author
      ? await repo.likedSubjects(
          author,
          page.comments.map((comment) => comment.id),
        )
      : new Set<string>();
    return json(200, {
      mode,
      comments: page.comments.map((comment) => publicComment(comment, liked.has(comment.id))),
      nextCursor: page.nextCursor,
    });
  }

  async function postComment(request: Request): Promise<Response> {
    const repo = await store();
    if (!repo) return comingSoon();
    const author = await sessionAddress(request);
    if (!author) return json(401, { error: "Sign in with your wallet." });
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const marketKey = cleanKey(str(body.marketKey));
    const resolved = marketKey ? resolveMarketKey(marketKey, now()) : null;
    const clean = sanitizeText(str(body.body), COMMENT_MAX);
    if (!marketKey || !resolved) return json(400, { error: "Unknown market." });
    if (clean.error) return json(400, { error: clean.error });
    if (
      !(await consume(repo, "comment", author, [
        [15_000, 1],
        [3_600_000, 30],
      ]))
    ) {
      return json(429, { error: "Slow down and try again." });
    }
    let parentId = cleanKey(str(body.parentId), 80) || null;
    if (parentId) {
      const parent = await repo.getComment(parentId);
      if (!parent || parent.marketKey !== marketKey)
        return json(400, { error: "That thread is gone." });
      if (parent.parentId) parentId = parent.parentId;
    }
    const held = await holderSnapshot(resolved.onchainId, author);
    const comment: CommentRow = {
      id: newId("cmt"),
      marketKey,
      author,
      parentId,
      body: clean.text,
      createdAt: now(),
      likes: 0,
      holder: held.holder,
      holderSide: held.holderSide,
      holderShares: held.holderShares,
      hidden: false,
    };
    await repo.insertComment(comment);
    return json(201, { comment: publicComment(comment, false) });
  }

  async function like(request: Request): Promise<Response> {
    const repo = await store();
    if (!repo) return comingSoon();
    const author = await sessionAddress(request);
    if (!author) return json(401, { error: "Sign in with your wallet." });
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const id = cleanKey(str(body.id));
    if (!id) return json(400, { error: "Missing comment." });
    if (!(await repo.getComment(id))) return json(404, { error: "That comment is gone." });
    if (!(await consume(repo, "like", author, [[3_600_000, 60]]))) {
      return json(429, { error: "Slow down and try again." });
    }
    const likes = await repo.toggleLike(id, author);
    const liked = (await repo.likedSubjects(author, [id])).has(id);
    return json(200, { id, likes, liked });
  }

  async function report(request: Request): Promise<Response> {
    const repo = await store();
    if (!repo) return comingSoon();
    const author = await sessionAddress(request);
    if (!author) return json(401, { error: "Sign in with your wallet." });
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const id = cleanKey(str(body.id));
    const reason = sanitizeText(str(body.reason) || "spam", 200);
    if (!id) return json(400, { error: "Missing comment." });
    if (reason.error && str(body.reason)) return json(400, { error: reason.error });
    if (!(await consume(repo, "report", author, [[3_600_000, 10]]))) {
      return json(429, { error: "Slow down and try again." });
    }
    const result = await repo.report({
      id: newId("rpt"),
      subject: id,
      reporter: author,
      reason: reason.text || "spam",
      kind: "comment",
    });
    if (result === "duplicate") return json(409, { error: "Already reported." });
    return json(200, { ok: true });
  }

  async function chainGate(request: Request): Promise<Response | null> {
    const repo = (await store()) ?? fallbackLimits;
    const ip = clientIp(request, env);
    const ok = await consume(repo, "chain-ip", ip, [[60_000, ip === "unknown" ? 10 : 30]]);
    if (!ok) return json(429, { error: "Slow down and try again." });
    return null;
  }

  async function listCalls(request: Request, url: URL): Promise<Response> {
    const gated = await chainGate(request);
    if (gated) return gated;
    if (mode === "disabled") return json(200, { mode, notice: "Comments coming soon", calls: [] });
    const repo = await store();
    if (!repo) return json(200, { mode, notice: "Comments coming soon", calls: [] });
    const marketKey = cleanKey(url.searchParams.get("marketKey") ?? "");
    if (marketKey && !resolveMarketKey(marketKey, now()))
      return json(400, { error: "Unknown market." });
    const calls = await repo.listCalls(marketKey || undefined);
    const marks = await marksFor(calls);
    return json(200, {
      mode,
      calls: calls.map((call) => {
        const prices = call.onchainId == null ? null : marks.get(String(call.onchainId));
        const mark = prices?.[call.outcome] ?? null;
        return attachCall(call, mark);
      }),
    });
  }

  async function postCall(request: Request): Promise<Response> {
    const repo = await store();
    if (!repo) return comingSoon();
    const author = await sessionAddress(request);
    if (!author) return json(401, { error: "Sign in with your wallet." });
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const marketKey = cleanKey(str(body.marketKey));
    const side = sideOf(body.side);
    const outcome = onchainOf(body.outcome);
    const thesis = sanitizeText(str(body.thesis), THESIS_MAX);
    const onchainId = onchainOf(body.onchainId);
    const sideMatches =
      (outcome === 0 && (side === "yes" || side === "up")) ||
      (outcome !== 0 && (side === "no" || side === "down"));
    const resolved = marketKey ? resolveMarketKey(marketKey, now()) : null;
    if (!marketKey || !resolved || !side || outcome == null || !sideMatches)
      return json(400, { error: "Pick a side." });
    if (thesis.error) return json(400, { error: thesis.error });
    if (resolved.onchainId == null) return json(400, { error: "This market is not on chain yet." });
    if (onchainId != null && onchainId !== resolved.onchainId) {
      return json(400, { error: "That call does not match this market." });
    }
    const onchainMarket = resolved.onchainId;
    if (
      !(await consume(repo, "call", author, [
        [60_000, 1],
        [86_400_000, 20],
      ]))
    ) {
      return json(429, { error: "Slow down and try again." });
    }
    let snapshot;
    try {
      snapshot = await chain().snapshot(onchainMarket);
    } catch {
      return json(503, { error: "Couldn't read the market price. Try again." });
    }
    if (snapshot.status !== "open") return json(400, { error: "This market is not open." });
    const entry = snapshot.prices[outcome];
    if (entry == null) return json(400, { error: "That outcome is not on this market." });
    if ((await repo.listCalls(marketKey)).some((call) => call.author === author)) {
      return json(409, { error: "You already called this market." });
    }
    const call: CallRow = {
      id: newId("call"),
      marketKey,
      onchainId: onchainMarket,
      author,
      outcome,
      side,
      entryPrice: entry,
      odds: entry > 0 ? Math.round((1 / entry) * 100) / 100 : null,
      blockNumber: snapshot.blockNumber.toString(),
      thesis: thesis.text,
      createdAt: now(),
      verified: true,
      hidden: false,
      likes: 0,
    };
    await repo.insertCall(call);
    return json(201, { call: attachCall(call, entry) });
  }

  async function leaderboard(request: Request): Promise<Response> {
    const gated = await chainGate(request);
    if (gated) return gated;
    let books = new Map<string, TraderBook>();
    let marks = new Map<string, number[]>();
    try {
      const book = await chain().book();
      if (book.indexed !== false) books = buildBooks(book);
      marks = new Map(
        book.markets.map((market) => [
          market.marketId,
          market.pricesWad.map((price) => Number(formatPrice(price))),
        ]),
      );
    } catch {
      books = new Map();
    }
    const traders = [...books.values()]
      .map((trader) => ({
        address: trader.address,
        pnl: rawToNumber(trader.allTime),
        pnlLabel: formatSignedUsd(trader.allTime),
        winRate: trader.winRate,
        markets: trader.markets.length,
        explorer: explorerAddress(trader.address),
      }))
      .sort((a, b) => b.pnl - a.pnl)
      .slice(0, 25);
    const repo = await store();
    if (mode === "disabled" || !repo) {
      return json(200, { mode, notice: "Comments coming soon", callers: [], traders });
    }
    const calls = await repo.listCalls();
    const byAuthor = new Map<string, CallRow[]>();
    for (const call of calls) {
      const list = byAuthor.get(call.author) ?? [];
      list.push(call);
      byAuthor.set(call.author, list);
    }
    const callers = [...byAuthor.entries()].map(([address, list]) => {
      let hits = 0;
      let scored = 0;
      let returnSum = 0;
      for (const call of list) {
        const mark =
          call.onchainId == null
            ? null
            : (marks.get(String(call.onchainId))?.[call.outcome] ?? null);
        if (mark == null || call.entryPrice <= 0) continue;
        const entryCents = Math.round(call.entryPrice * 100);
        const markCents = Math.round(mark * 100);
        if (entryCents === markCents) continue;
        scored += 1;
        if (markCents > entryCents) hits += 1;
        returnSum += (mark - call.entryPrice) / call.entryPrice;
      }
      const accuracy = scored ? hits / scored : null;
      const avgReturn = scored ? returnSum / scored : null;
      const trader = books.get(address);
      return {
        address,
        calls: list.length,
        accuracy,
        avgReturn,
        pnl: trader ? rawToNumber(trader.allTime) : null,
        pnlLabel: trader ? formatSignedUsd(trader.allTime) : null,
        winRate: trader?.winRate ?? null,
        explorer: explorerAddress(address),
      };
    });
    callers.sort(
      (a, b) =>
        (b.accuracy ?? -1) - (a.accuracy ?? -1) ||
        (b.avgReturn ?? -1) - (a.avgReturn ?? -1) ||
        b.calls - a.calls,
    );
    return json(200, { mode, callers, traders });
  }

  async function chainView(request: Request, url: URL): Promise<Response> {
    const gated = await chainGate(request);
    if (gated) return gated;
    const marketKey = cleanKey(url.searchParams.get("marketKey") ?? "");
    const resolved = marketKey ? resolveMarketKey(marketKey, now()) : null;
    const supplied = onchainOf(url.searchParams.get("onchainId"));
    if (supplied != null && resolved && supplied !== resolved.onchainId) {
      return json(400, { error: "That market does not match." });
    }
    const onchainId = resolved?.onchainId ?? null;
    const requested = (url.searchParams.get("addresses") ?? "")
      .split(",")
      .map((item) => addressOf(item))
      .filter((item): item is string => Boolean(item))
      .slice(0, 40);
    if (onchainId == null) {
      return json(200, {
        chain: false,
        indexed: false,
        holders: [],
        positions: [],
        activity: [],
        traders: {},
      });
    }
    try {
      const book = await chain().book();
      if (book.indexed === false) {
        return json(200, {
          chain: true,
          indexed: false,
          block: book.blockNumber.toString(),
          names: [],
          prices: [],
          holders: [],
          positions: [],
          activity: [],
          traders: {},
        });
      }
      const books = buildBooks(book);
      const market = book.markets.find((item) => item.marketId === String(onchainId));
      const trades = book.trades.filter((trade) => trade.marketId === String(onchainId));
      const holders = [];
      const positions = [];
      for (const trader of books.values()) {
        const row = trader.markets.find((item) => item.marketId === String(onchainId));
        const position = primaryPosition(row);
        if (!position || !row) continue;
        const avg = position.shares > 0n ? Number(position.cost) / Number(position.shares) : 0;
        const common = {
          address: trader.address,
          label: position.label,
          sharesLabel: formatShares(position.shares),
          pnl: rawToNumber(row.pnl),
          pnlLabel: formatSignedUsd(row.pnl),
          explorer: explorerAddress(trader.address),
        };
        holders.push({ ...common, value: rawToNumber(position.value) });
        positions.push({ ...common, avgLabel: `${Math.round(avg * 100)}¢` });
      }
      holders.sort((a, b) => b.value - a.value);
      positions.sort((a, b) => b.pnl - a.pnl);
      const activity = [...trades]
        .reverse()
        .slice(0, 40)
        .map((trade) => ({
          id: `${trade.block}-${trade.logIndex}`,
          address: trade.trader,
          side: trade.isBuy ? "buy" : "sell",
          label: market?.names[trade.outcome]
            ? market.names[trade.outcome]
            : trade.outcome === 0
              ? "YES"
              : "NO",
          amountLabel: formatSignedUsd(trade.collateral).replace("+", ""),
          priceLabel: `${Math.round(Number(formatPrice(trade.priceWad)) * 100)}¢`,
          block: String(trade.block),
          explorer: explorerAddress(trade.trader),
        }));
      const traders: Record<string, unknown> = {};
      const wanted = new Set<string>([...requested, ...holders.map((row) => row.address)]);
      for (const address of wanted) {
        const trader = books.get(address);
        const row = trader?.markets.find((item) => item.marketId === String(onchainId));
        const position = primaryPosition(row);
        traders[address] = {
          positionLabel: position
            ? `${position.label} ${formatShares(position.shares)} sh${position.transferred ? " transferred" : ""}`
            : null,
          pnl: row ? rawToNumber(row.pnl) : null,
          pnlLabel: row ? formatSignedUsd(row.pnl) : null,
          allTime: trader ? rawToNumber(trader.allTime) : null,
          allTimeLabel: trader ? formatSignedUsd(trader.allTime) : null,
          winRate: trader?.winRate ?? null,
          winRateLabel: trader?.winRate == null ? null : `${Math.round(trader.winRate * 100)}%`,
          explorer: explorerAddress(address),
        };
      }
      return json(200, {
        chain: true,
        indexed: true,
        block: book.blockNumber.toString(),
        names: market?.names ?? [],
        prices: market ? market.pricesWad.map((price) => Number(formatPrice(price))) : [],
        holders: holders.slice(0, 20),
        positions: positions.slice(0, 20),
        activity,
        traders,
      });
    } catch {
      return json(200, { chain: false, holders: [], positions: [], activity: [], traders: {} });
    }
  }

  async function hide(request: Request): Promise<Response> {
    const repo = await store();
    if (!repo) return comingSoon();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const message = str(body.message);
    const signature = str(body.signature);
    const parsed = parseAdminMessage(message);
    if (!parsed) return json(400, { error: "Sign the hide message." });
    const nonce = await repo.getNonce(parsed.nonce);
    const presented = readCookie(request.headers.get("cookie"), PRESESSION_COOKIE);
    if (
      !nonce ||
      nonce.message !== message ||
      nonce.expiresAt <= now() ||
      !presented ||
      !nonce.bindHash ||
      hashToken(presented) !== nonce.bindHash
    ) {
      return json(401, { error: "That signature expired." });
    }
    if (!sameAddress(nonce.address, owner)) return json(403, { error: "Not allowed." });
    const ok = await signatureMatches(owner, message, signature);
    if (!ok) return json(403, { error: "Not allowed." });
    const taken = await repo.takeNonce(parsed.nonce);
    if (!taken) return json(401, { error: "That signature expired." });
    if (!(await consume(repo, "admin", owner.toLowerCase(), [[10 * 60_000, 30]]))) {
      return json(429, { error: "Slow down and try again." });
    }
    const hidden = await repo.setHidden(parsed.kind, parsed.id, parsed.hide);
    if (!hidden) return json(404, { error: "Not found." });
    return json(200, { ok: true, hidden: parsed.hide });
  }

  return { mode, handle };
}

function formatPrice(wad: bigint): string {
  const whole = wad / 10n ** 18n;
  const frac = wad % 10n ** 18n;
  const micros = frac / 10n ** 12n;
  return `${whole}.${micros.toString().padStart(6, "0")}`;
}

let singleton: ReturnType<typeof createSocialApp> | null = null;

export function handleSocialRequest(request: Request): Promise<Response> {
  singleton ??= createSocialApp();
  return singleton.handle(request);
}
