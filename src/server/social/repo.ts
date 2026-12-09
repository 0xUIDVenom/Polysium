import type { CallRow, CommentRow, NonceRow, ReportRow, SessionRow, SocialRepo } from "./types.ts";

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
      nonces.set(row.nonce, row);
    },
    async takeNonce(nonce) {
      const row = nonces.get(nonce) ?? null;
      if (row) nonces.delete(nonce);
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
    async listComments(marketKey) {
      return comments
        .filter((comment) => comment.marketKey === marketKey && !comment.hidden)
        .map((comment) => ({ ...comment, likes: likes.get(comment.id)?.size ?? 0 }))
        .sort((a, b) => a.createdAt - b.createdAt);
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
      calls.push(row);
    },
    async listCalls(marketKey) {
      return calls
        .filter((call) => !call.hidden && (!marketKey || call.marketKey === marketKey))
        .map((call) => ({ ...call, likes: likes.get(call.id)?.size ?? 0 }))
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    async countSince(action, address, since) {
      const key = address.toLowerCase();
      return actions.filter(
        (item) => item.action === action && item.address === key && item.at >= since,
      ).length;
    },
    async recordAction(action, address, at) {
      actions.push({ action, address: address.toLowerCase(), at });
    },
  };
}

let memorySingleton: SocialRepo | null = null;

export function getMemoryRepo(): SocialRepo {
  memorySingleton ??= createMemoryRepo();
  return memorySingleton;
}
