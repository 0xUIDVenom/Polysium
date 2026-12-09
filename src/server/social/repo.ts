import { encodeCursor } from "./markets.ts";
import type {
  CallRow,
  CommentQuery,
  CommentRow,
  NonceRow,
  ReportRow,
  SessionRow,
  SocialRepo,
} from "./types.ts";

export function createMemoryRepo(): SocialRepo {
  const nonces = new Map<string, NonceRow>();
  const sessions = new Map<string, SessionRow>();
  const comments: CommentRow[] = [];
  const calls: CallRow[] = [];
  const likes = new Map<string, Set<string>>();
  const reports: ReportRow[] = [];
  const actions: Array<{ action: string; address: string; at: number }> = [];

  return {
    async putNonce(row) {
      pruneMemory(nonces, actions, row.expiresAt);
      nonces.set(row.nonce, row);
    },
    async getNonce(nonce) {
      return nonces.get(nonce) ?? null;
    },
    async takeNonce(nonce) {
      // Get and delete with no await between them, matching DELETE ... RETURNING:
      // one of several parallel verifies receives the row, the rest receive null.
      const row = nonces.get(nonce);
      if (!row) return null;
      nonces.delete(nonce);
      return row;
    },
    async putSession(row) {
      sessions.set(row.tokenHash, row);
    },
    async getSession(tokenHash) {
      return sessions.get(tokenHash) ?? null;
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async insertComment(row) {
      comments.push(row);
    },
    async getComment(id) {
      const row = comments.find((comment) => comment.id === id && !comment.hidden);
      return row ? { ...row, likes: likes.get(row.id)?.size ?? 0 } : null;
    },
    async listComments(marketKey, query) {
      return pageComments(comments, likes, marketKey, query);
    },
    async toggleLike(subject, author) {
      const set = likes.get(subject) ?? new Set<string>();
      const key = author.toLowerCase();
      if (set.has(key)) set.delete(key);
      else set.add(key);
      likes.set(subject, set);
      return set.size;
    },
    async likedSubjects(author, subjects) {
      const key = author.toLowerCase();
      const found = new Set<string>();
      for (const subject of subjects) {
        if (likes.get(subject)?.has(key)) found.add(subject);
      }
      return found;
    },
    async report(row) {
      if (reports.some((item) => item.subject === row.subject && item.reporter === row.reporter))
        return "duplicate";
      reports.push(row);
      return "ok";
    },
    async setHidden(kind, id, hidden) {
      const list = kind === "comment" ? comments : calls;
      const row = list.find((item) => item.id === id);
      if (!row) return false;
      row.hidden = hidden;
      return true;
    },
    async insertCall(row) {
      if (calls.some((call) => call.marketKey === row.marketKey && call.author === row.author)) {
        const error = new Error("duplicate call") as Error & { code: string };
        error.code = "23505";
        throw error;
      }
      calls.push(row);
    },
    async countCallsByAuthor(marketKey, author) {
      const who = author.toLowerCase();
      return calls.filter((call) => call.marketKey === marketKey && call.author === who).length;
    },
    async listCalls(marketKey) {
      return calls
        .filter((call) => !call.hidden && (!marketKey || call.marketKey === marketKey))
        .map((call) => ({ ...call, likes: likes.get(call.id)?.size ?? 0 }))
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    async tryConsume(action, subject, rules, at) {
      pruneMemory(nonces, actions, at);
      const key = subject.toLowerCase();
      for (const rule of rules) {
        const count = actions.filter(
          (item) =>
            item.action === action &&
            item.address === key &&
            item.at >= at - rule.windowMs &&
            item.at <= at,
        ).length;
        if (count >= rule.max) return false;
      }
      actions.push({ action, address: key, at });
      return true;
    },
  };
}

function pruneMemory(
  nonces: Map<string, NonceRow>,
  actions: Array<{ action: string; address: string; at: number }>,
  at: number,
) {
  let dropped = 0;
  for (const [nonce, row] of nonces) {
    if (row.expiresAt > at) continue;
    nonces.delete(nonce);
    dropped += 1;
    if (dropped >= 100) break;
  }
  const cutoff = at - 48 * 60 * 60 * 1000;
  let removed = 0;
  for (let i = actions.length - 1; i >= 0 && removed < 200; i -= 1) {
    if (actions[i].at >= cutoff) continue;
    actions.splice(i, 1);
    removed += 1;
  }
}

function withLikes(row: CommentRow, likes: Map<string, Set<string>>): CommentRow {
  return { ...row, likes: likes.get(row.id)?.size ?? 0 };
}

export function pageComments(
  comments: CommentRow[],
  likes: Map<string, Set<string>>,
  marketKey: string,
  query: CommentQuery,
) {
  let roots = comments.filter(
    (comment) => comment.marketKey === marketKey && !comment.hidden && !comment.parentId,
  );
  if (query.holdersOnly) roots = roots.filter((comment) => comment.holder);
  roots.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  if (query.cursor) {
    const cursor = query.cursor;
    roots = roots.filter(
      (comment) =>
        comment.createdAt < cursor.createdAt ||
        (comment.createdAt === cursor.createdAt && comment.id < cursor.id),
    );
  }
  const limit = Math.min(Math.max(query.limit, 1), 50);
  const page = roots.slice(0, limit);
  const next = roots.length > limit ? page[page.length - 1] : undefined;
  const ids = new Set(page.map((comment) => comment.id));
  const replies = comments
    .filter((comment) => comment.parentId && ids.has(comment.parentId) && !comment.hidden)
    .sort((a, b) => a.createdAt - b.createdAt);
  return {
    comments: [...page, ...replies].map((comment) => withLikes(comment, likes)),
    nextCursor: next ? encodeCursor(next.createdAt, next.id) : null,
  };
}

let memorySingleton: SocialRepo | null = null;

export function getMemoryRepo(): SocialRepo {
  memorySingleton ??= createMemoryRepo();
  return memorySingleton;
}
