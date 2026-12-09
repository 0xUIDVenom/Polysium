import pg from "pg";
import type { CallRow, CommentRow, Side, SocialRepo } from "./types.ts";

type Row = Record<string, unknown>;

function num(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function str(value: unknown): string | null {
  if (value == null) return null;
  return String(value);
}

function commentOf(row: Row): CommentRow {
  return {
    id: String(row.id),
    marketKey: String(row.market_key),
    author: String(row.author),
    parentId: str(row.parent_id),
    body: String(row.body),
    createdAt: num(row.created_at),
    likes: num(row.likes),
    holder: Boolean(row.holder_side),
    holderSide: str(row.holder_side),
    holderShares: str(row.holder_shares),
    hidden: Boolean(row.hidden),
  };
}

function callOf(row: Row): CallRow {
  const side = String(row.side);
  return {
    id: String(row.id),
    marketKey: String(row.market_key ?? row.market_id),
    onchainId: row.onchain_id == null ? null : num(row.onchain_id),
    author: String(row.author),
    outcome: num(row.outcome),
    side: (side === "no" || side === "up" || side === "down" ? side : "yes") as Side,
    entryPrice: num(row.entry_price),
    odds: row.odds == null ? null : num(row.odds),
    blockNumber: str(row.block_number),
    thesis: String(row.thesis),
    createdAt: num(row.created_at),
    verified: Boolean(row.verified),
    hidden: Boolean(row.hidden),
    likes: num(row.likes),
  };
}

export function createPostgresRepo(connectionString: string): SocialRepo {
  const pool = new pg.Pool({ connectionString, max: 3 });
  const q = async (text: string, params: unknown[] = []) => {
    const result = await pool.query(text, params);
    return result.rows as Row[];
  };

  return {
    async putNonce(row) {
      await q(
        `insert into social_siwe_nonces (nonce, address, expires_at, message)
         values ($1, $2, to_timestamp($3 / 1000.0), $4)
         on conflict (nonce) do update set address = excluded.address, expires_at = excluded.expires_at, message = excluded.message`,
        [row.nonce, row.address, row.expiresAt, row.message],
      );
    },
    async takeNonce(nonce) {
      const rows = await q(
        `delete from social_siwe_nonces where nonce = $1 returning nonce, address, message, expires_at`,
        [nonce],
      );
      const row = rows[0];
      if (!row || !row.message) return null;
      return {
        nonce: String(row.nonce),
        address: String(row.address ?? ""),
        message: String(row.message),
        expiresAt: num(row.expires_at),
      };
    },
    async putSession(row) {
      await q(
        `insert into social_sessions (token_hash, address, expires_at) values ($1, $2, to_timestamp($3 / 1000.0))
         on conflict (token_hash) do update set address = excluded.address, expires_at = excluded.expires_at`,
        [row.tokenHash, row.address, row.expiresAt],
      );
    },
    async getSession(tokenHash) {
      const rows = await q(
        `select token_hash, address, expires_at from social_sessions where token_hash = $1 and expires_at > now()`,
        [tokenHash],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        tokenHash: String(row.token_hash),
        address: String(row.address),
        expiresAt: num(row.expires_at),
      };
    },
    async deleteSession(tokenHash) {
      await q(`delete from social_sessions where token_hash = $1`, [tokenHash]);
    },
    async insertComment(row) {
      await q(
        `insert into social_comments (id, market_id, author, parent_id, body, holder_side, holder_shares, hidden)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          row.id,
          row.marketKey,
          row.author,
          row.parentId,
          row.body,
          row.holderSide,
          row.holderShares,
          row.hidden,
        ],
      );
    },
    async listComments(marketKey) {
      const rows = await q(
        `select c.id, c.market_id as market_key, c.author, c.parent_id, c.body, c.created_at,
                c.holder_side, c.holder_shares, c.hidden,
                (select count(*) from social_likes l where l.subject = c.id) as likes
         from social_comments c
         where c.market_id = $1 and c.hidden = false
         order by c.created_at asc
         limit 300`,
        [marketKey],
      );
      return rows.map(commentOf);
    },
    async toggleLike(subject, author) {
      const key = author.toLowerCase();
      const existing = await q(`select 1 from social_likes where subject = $1 and author = $2`, [
        subject,
        key,
      ]);
      if (existing.length) {
        await q(`delete from social_likes where subject = $1 and author = $2`, [subject, key]);
      } else {
        await q(
          `insert into social_likes (subject, author) values ($1, $2) on conflict do nothing`,
          [subject, key],
        );
      }
      const rows = await q(`select count(*)::int as n from social_likes where subject = $1`, [
        subject,
      ]);
      return num(rows[0]?.n);
    },
    async likedSubjects(author, subjects) {
      if (!subjects.length) return new Set();
      const rows = await q(
        `select subject from social_likes where author = $1 and subject = any($2::text[])`,
        [author.toLowerCase(), subjects],
      );
      return new Set(rows.map((row) => String(row.subject)));
    },
    async report(row) {
      const existing = await q(
        `select 1 from social_reports where subject = $1 and reporter = $2`,
        [row.subject, row.reporter],
      );
      if (existing.length) return "duplicate";
      await q(
        `insert into social_reports (id, subject, reporter, reason, kind) values ($1, $2, $3, $4, $5)`,
        [row.id, row.subject, row.reporter, row.reason, row.kind],
      );
      return "ok";
    },
    async setHidden(kind, id, hidden) {
      const table = kind === "comment" ? "social_comments" : "social_calls";
      const rows = await q(`update ${table} set hidden = $1 where id = $2 returning id`, [
        hidden,
        id,
      ]);
      return rows.length > 0;
    },
    async insertCall(row) {
      await q(
        `insert into social_calls
          (id, market_id, author, outcome, side, entry_price, thesis, conviction, status, market_key, onchain_id, block_number, odds, verified, hidden)
         values ($1, $2, $3, $4, $5, $6, $7, 1, 'open', $2, $8, $9, $10, $11, false)`,
        [
          row.id,
          row.marketKey,
          row.author,
          row.outcome,
          row.side,
          row.entryPrice,
          row.thesis,
          row.onchainId,
          row.blockNumber,
          row.odds,
          row.verified,
        ],
      );
    },
    async listCalls(marketKey) {
      const rows = marketKey
        ? await q(
            `select id, market_id, market_key, onchain_id, author, outcome, side, entry_price, odds, block_number,
                    thesis, created_at, verified, hidden,
                    (select count(*) from social_likes l where l.subject = social_calls.id) as likes
             from social_calls
             where hidden = false and (market_id = $1 or market_key = $1)
             order by created_at desc
             limit 200`,
            [marketKey],
          )
        : await q(
            `select id, market_id, market_key, onchain_id, author, outcome, side, entry_price, odds, block_number,
                    thesis, created_at, verified, hidden,
                    (select count(*) from social_likes l where l.subject = social_calls.id) as likes
             from social_calls
             where hidden = false
             order by created_at desc
             limit 500`,
          );
      return rows.map(callOf);
    },
    async countSince(action, address, since) {
      const rows = await q(
        `select count(*)::int as n from social_actions where action = $1 and address = $2 and at_ms >= $3`,
        [action, address.toLowerCase(), since],
      );
      return num(rows[0]?.n);
    },
    async recordAction(action, address, at) {
      await q(`insert into social_actions (action, address, at_ms) values ($1, $2, $3)`, [
        action,
        address.toLowerCase(),
        at,
      ]);
    },
  };
}

let postgresSingleton: SocialRepo | null = null;

export function getPostgresRepo(connectionString: string): SocialRepo {
  postgresSingleton ??= createPostgresRepo(connectionString);
  return postgresSingleton;
}
