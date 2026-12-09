import pg from "pg";
import { encodeCursor } from "./markets.ts";
import type { CallRow, CommentRow, Side, SocialRepo } from "./types.ts";

const COMMENT_SQL = `select c.id, c.market_id as market_key, c.author, c.parent_id, c.body, c.created_at,
                c.holder_side, c.holder_shares, c.hidden,
                (select count(*) from social_likes l where l.subject = c.id) as likes
         from social_comments c`;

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
        `delete from social_siwe_nonces where nonce in (
           select nonce from social_siwe_nonces where expires_at < to_timestamp($1 / 1000.0) limit 100
         )`,
        [row.expiresAt],
      );
      await q(
        `insert into social_siwe_nonces (nonce, address, expires_at, message, bind_hash)
         values ($1, $2, to_timestamp($3 / 1000.0), $4, $5)
         on conflict (nonce) do update set address = excluded.address, expires_at = excluded.expires_at, message = excluded.message, bind_hash = excluded.bind_hash`,
        [row.nonce, row.address, row.expiresAt, row.message, row.bindHash ?? null],
      );
    },
    async getNonce(nonce) {
      const rows = await q(
        `select nonce, address, message, expires_at, bind_hash from social_siwe_nonces where nonce = $1`,
        [nonce],
      );
      const row = rows[0];
      if (!row || !row.message) return null;
      return {
        nonce: String(row.nonce),
        address: String(row.address ?? ""),
        message: String(row.message),
        expiresAt: num(row.expires_at),
        bindHash: row.bind_hash == null ? undefined : String(row.bind_hash),
      };
    },
    async takeNonce(nonce) {
      const rows = await q(
        `delete from social_siwe_nonces where nonce = $1 returning nonce, address, message, expires_at, bind_hash`,
        [nonce],
      );
      const row = rows[0];
      if (!row || !row.message) return null;
      return {
        nonce: String(row.nonce),
        address: String(row.address ?? ""),
        message: String(row.message),
        expiresAt: num(row.expires_at),
        bindHash: row.bind_hash == null ? undefined : String(row.bind_hash),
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
    async getComment(id) {
      const rows = await q(`${COMMENT_SQL} where c.id = $1 and c.hidden = false`, [id]);
      return rows[0] ? commentOf(rows[0]) : null;
    },
    async listComments(marketKey, query) {
      const limit = Math.min(Math.max(query.limit, 1), 50);
      const params: unknown[] = [marketKey];
      let cursorSql = "";
      if (query.cursor) {
        params.push(new Date(query.cursor.createdAt), query.cursor.id);
        cursorSql = ` and (c.created_at < $2 or (c.created_at = $2 and c.id < $3))`;
      }
      if (query.holdersOnly) cursorSql += ` and c.holder_side is not null`;
      params.push(limit + 1);
      const limitParam = `$${params.length}`;
      const roots = (
        await q(
          `${COMMENT_SQL}
           where c.market_id = $1 and c.hidden = false and c.parent_id is null${cursorSql}
           order by c.created_at desc, c.id desc
           limit ${limitParam}`,
          params,
        )
      ).map(commentOf);
      const page = roots.slice(0, limit);
      const next = roots.length > limit ? page[page.length - 1] : undefined;
      const replies = page.length
        ? (
            await q(
              `${COMMENT_SQL}
               where c.hidden = false and c.parent_id = any($1::text[])
               order by c.created_at asc`,
              [page.map((comment) => comment.id)],
            )
          ).map(commentOf)
        : [];
      return {
        comments: [...page, ...replies],
        nextCursor: next ? encodeCursor(next.createdAt, next.id) : null,
      };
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
    async countCallsByAuthor(marketKey, author) {
      const rows = await q(
        `select count(*)::int as n from social_calls
         where author = $1 and (market_key = $2 or market_id = $2)`,
        [author.toLowerCase(), marketKey],
      );
      return Number(rows[0]?.n ?? 0);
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
    async tryConsume(action, subject, rules, at) {
      const key = subject.toLowerCase();
      const lock = `${action}:${key}`;
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("select pg_advisory_xact_lock(hashtext($1))", [lock]);
        for (const rule of rules) {
          const rows = await client.query(
            `select count(*)::int as n from social_actions where action = $1 and address = $2 and at_ms >= $3 and at_ms <= $4`,
            [action, key, at - rule.windowMs, at],
          );
          if (Number(rows.rows[0]?.n ?? 0) >= rule.max) {
            await client.query("rollback");
            return false;
          }
        }
        await client.query(
          `insert into social_actions (action, address, at_ms) values ($1, $2, $3)`,
          [action, key, at],
        );
        await client.query(
          `delete from social_actions where ctid in (
             select ctid from social_actions where at_ms < $1 limit 200
           )`,
          [at - 48 * 60 * 60 * 1000],
        );
        await client.query(
          `delete from social_siwe_nonces where nonce in (
             select nonce from social_siwe_nonces where expires_at < to_timestamp($1 / 1000.0) limit 100
           )`,
          [at],
        );
        await client.query("commit");
        return true;
      } catch (error) {
        try {
          await client.query("rollback");
        } catch {
          // The connection may already be closed.
        }
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

let postgresSingleton: SocialRepo | null = null;

export function getPostgresRepo(connectionString: string): SocialRepo {
  postgresSingleton ??= createPostgresRepo(connectionString);
  return postgresSingleton;
}
