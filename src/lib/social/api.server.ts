import { createServerFn } from "@tanstack/react-start";
import { verifyMessage } from "viem";
import { commentMessage, followMessage, plain, profileMessage } from "@/lib/social/messages";

type CommentRow = {
  id: string;
  marketId: string;
  author: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  holderSide: string | null;
  holderShares: string | null;
  xHandle: string | null;
  displayName: string | null;
};

type ProfileRow = {
  address: string;
  handle: string | null;
  displayName: string | null;
  bio: string;
  xHandle: string | null;
  avatarUrl: string | null;
  joined: string | null;
};

const hits = new Map<string, number[]>();

function limited(key: string, windowMs: number, max: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

const clean = plain;

async function sqlOrNull() {
  if (!process.env.DATABASE_URL?.trim()) return null;
  const { getSql } = await import("@/lib/db");
  return getSql();
}

export const listMarketComments = createServerFn({ method: "GET" })
  .inputValidator((marketId: string) => marketId)
  .handler(async ({ data: marketId }): Promise<{ configured: boolean; comments: CommentRow[] }> => {
    const sql = await sqlOrNull();
    if (!sql) return { configured: false, comments: [] };
    const rows = await sql<CommentRow>`
      select c.id, c.market_id as "marketId", c.author, c.parent_id as "parentId", c.body,
             c.created_at as "createdAt", c.holder_side as "holderSide", c.holder_shares as "holderShares",
             p.x_handle as "xHandle", p.display_name as "displayName"
      from social_comments c
      left join social_profiles p on lower(p.address) = lower(c.author)
      where c.market_id = ${marketId}
      order by c.created_at asc
      limit 200
    `;
    return { configured: true, comments: rows };
  });

export const postMarketComment = createServerFn({ method: "POST" })
  .inputValidator((input: {
    address: `0x${string}`;
    signature: `0x${string}`;
    marketId: string;
    parentId?: string;
    body: string;
    holderSide?: string;
    holderShares?: string;
  }) => input)
  .handler(async ({ data }) => {
    const sql = await sqlOrNull();
    if (!sql) return { error: "Social storage is not configured." };
    const body = clean(data.body, 500);
    const marketId = clean(data.marketId, 80);
    const parentId = clean(data.parentId ?? "", 80);
    if (!body || !marketId) return { error: "Write a comment." };
    if (!limited(data.address.toLowerCase(), 15_000, 1)) return { error: "Slow down and try again." };
    const message = commentMessage(marketId, parentId, body);
    const ok = await verifyMessage({ address: data.address, message, signature: data.signature });
    if (!ok) return { error: "Signature did not match this wallet." };
    const id = `cmt-${Date.now().toString(36)}-${data.address.slice(2, 6)}`;
    await sql`
      insert into social_comments (id, market_id, author, parent_id, body, holder_side, holder_shares)
      values (${id}, ${marketId}, ${data.address.toLowerCase()}, ${parentId || null}, ${body}, ${data.holderSide ?? null}, ${data.holderShares ?? null})
    `;
    return { id };
  });

export const readSocialProfile = createServerFn({ method: "GET" })
  .inputValidator((address: string) => address)
  .handler(async ({ data: address }): Promise<{ configured: boolean; profile: ProfileRow | null; comments: CommentRow[] }> => {
    const sql = await sqlOrNull();
    if (!sql) return { configured: false, profile: null, comments: [] };
    const rows = await sql<ProfileRow>`
      select address, handle, display_name as "displayName", bio, x_handle as "xHandle",
             avatar_url as "avatarUrl", created_at as joined
      from social_profiles where lower(address) = ${address.toLowerCase()} limit 1
    `;
    const comments = await sql<CommentRow>`
      select id, market_id as "marketId", author, parent_id as "parentId", body, created_at as "createdAt",
             holder_side as "holderSide", holder_shares as "holderShares", null as "xHandle", null as "displayName"
      from social_comments where lower(author) = ${address.toLowerCase()}
      order by created_at desc limit 40
    `;
    return { configured: true, profile: rows[0] ?? null, comments };
  });

export const saveSocialProfile = createServerFn({ method: "POST" })
  .inputValidator((input: {
    address: `0x${string}`;
    signature: `0x${string}`;
    name: string;
    bio: string;
    xHandle?: string;
  }) => input)
  .handler(async ({ data }) => {
    const sql = await sqlOrNull();
    if (!sql) return { error: "Social storage is not configured." };
    const name = clean(data.name, 32);
    const bio = clean(data.bio, 160);
    const xHandle = clean(data.xHandle ?? "", 20).replace(/^@/, "");
    const message = profileMessage(name, bio);
    const ok = await verifyMessage({ address: data.address, message, signature: data.signature });
    if (!ok) return { error: "Signature did not match this wallet." };
    if (!limited(`profile:${data.address.toLowerCase()}`, 60_000, 5)) return { error: "Slow down and try again." };
    await sql`
      insert into social_profiles (address, handle, display_name, bio, x_handle)
      values (${data.address.toLowerCase()}, ${name || null}, ${name || null}, ${bio}, ${xHandle || null})
      on conflict (address) do update set
        display_name = excluded.display_name,
        handle = excluded.handle,
        bio = excluded.bio,
        x_handle = excluded.x_handle
    `;
    return { ok: true };
  });

export const followAddress = createServerFn({ method: "POST" })
  .inputValidator((input: { address: `0x${string}`; signature: `0x${string}`; followee: string; follow: boolean }) => input)
  .handler(async ({ data }) => {
    const sql = await sqlOrNull();
    if (!sql) return { error: "Social storage is not configured." };
    const message = followMessage(data.followee, data.follow);
    const ok = await verifyMessage({ address: data.address, message, signature: data.signature });
    if (!ok) return { error: "Signature did not match this wallet." };
    if (!limited(`follow:${data.address.toLowerCase()}`, 60_000, 30)) return { error: "Slow down and try again." };
    if (data.follow) {
      await sql`
        insert into social_follows (follower, followee) values (${data.address.toLowerCase()}, ${data.followee.toLowerCase()})
        on conflict do nothing
      `;
    } else {
      await sql`
        delete from social_follows where follower = ${data.address.toLowerCase()} and followee = ${data.followee.toLowerCase()}
      `;
    }
    return { ok: true };
  });

