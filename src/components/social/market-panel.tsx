import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAccount, useWalletClient } from "wagmi";
import type { Market } from "@/lib/markets";
import { COMMENT_MAX, THESIS_MAX } from "@/lib/social/types";
import {
  signInSocial,
  signOutSocial,
  socialGet,
  socialSend,
  shortAddress,
  relativeTime,
  SocialError,
  type ChainView,
  type LiveCall,
  type LiveComment,
  type SocialStatus,
  type TraderBadge,
} from "@/lib/social/live";

type Tab = "comments" | "calls" | "holders" | "positions" | "activity";
type Sort = "newest" | "top" | "holders";

function sideName(market: Market, outcome: number) {
  if (market.layout === "updown") return outcome === 0 ? "up" : "down";
  return outcome === 0 ? "yes" : "no";
}

function sideWord(market: Market, outcome: number) {
  return sideName(market, outcome).toUpperCase();
}

export function MarketSocial({ market, marketKey }: { market: Market; marketKey?: string }) {
  const key = marketKey ?? market.id;
  const client = useQueryClient();
  const { address } = useAccount();
  const { data: wallet } = useWalletClient();
  const [tab, setTab] = useState<Tab>("comments");
  const [sort, setSort] = useState<Sort>("newest");
  const [holdersOnly, setHoldersOnly] = useState(false);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [thesis, setThesis] = useState("");
  const [outcome, setOutcome] = useState(0);
  const [reporting, setReporting] = useState<string | null>(null);

  const status = useQuery({
    queryKey: ["social-status"],
    queryFn: () => socialGet<SocialStatus>("/api/social/status"),
    retry: false,
    staleTime: 30_000,
  });
  const dark = status.isError || status.data?.mode === "disabled";
  const session = useQuery({
    queryKey: ["social-session"],
    queryFn: () => socialGet<{ address: string | null }>("/api/social/auth/session"),
    enabled: !dark,
    retry: false,
  });
  const comments = useQuery({
    queryKey: ["social-comments", key],
    queryFn: () =>
      socialGet<{ comments: LiveComment[]; notice?: string; nextCursor: string | null }>(
        `/api/social/comments?marketKey=${encodeURIComponent(key)}&limit=30`,
      ),
    enabled: !dark,
    retry: false,
    refetchInterval: 20_000,
  });
  const [older, setOlder] = useState<LiveComment[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  useEffect(() => {
    setOlder([]);
    setNextCursor(comments.data?.nextCursor ?? null);
  }, [comments.dataUpdatedAt, comments.data?.nextCursor, key]);
  const calls = useQuery({
    queryKey: ["social-calls", key, market.onchainId],
    queryFn: () =>
      socialGet<{ calls: LiveCall[]; notice?: string }>(
        `/api/social/calls?marketKey=${encodeURIComponent(key)}${market.onchainId == null ? "" : `&onchainId=${market.onchainId}`}`,
      ),
    enabled: !dark,
    retry: false,
    refetchInterval: 20_000,
  });
  const authors = useMemo(() => {
    const set = new Set<string>();
    for (const comment of comments.data?.comments ?? []) set.add(comment.author);
    for (const call of calls.data?.calls ?? []) set.add(call.author);
    if (address) set.add(address.toLowerCase());
    return [...set].slice(0, 40);
  }, [comments.data, calls.data, address]);
  const chain = useQuery({
    queryKey: ["social-chain", key, authors.join(",")],
    retry: false,
    queryFn: () =>
      socialGet<ChainView>(
        `/api/social/chain?marketKey=${encodeURIComponent(key)}&addresses=${authors.map(encodeURIComponent).join(",")}`,
      ),
    refetchInterval: 30_000,
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["social-comments", key] });
    void client.invalidateQueries({ queryKey: ["social-calls", key] });
    void client.invalidateQueries({ queryKey: ["social-session"] });
  };

  async function ensureSession() {
    if (session.data?.address) return true;
    if (!address || !wallet) {
      toast.error("Connect a wallet to post.");
      return false;
    }
    try {
      await signInSocial(address, (message) => wallet.signMessage({ message }));
      await client.invalidateQueries({ queryKey: ["social-session"] });
      return true;
    } catch (error) {
      toast.error(error instanceof SocialError ? error.message : "Signature cancelled.");
      return false;
    }
  }

  const postComment = useMutation({
    mutationFn: async () => {
      if (!(await ensureSession())) throw new SocialError("Sign in with your wallet.", 401);
      return socialSend("/api/social/comments", {
        marketKey: key,
        parentId: replyTo ?? undefined,
        body,
      });
    },
    onSuccess: () => {
      setBody("");
      setReplyTo(null);
      refresh();
    },
    onError: (error) => {
      if (error instanceof SocialError && error.status !== 401) toast.error(error.message);
    },
  });

  const postCall = useMutation({
    mutationFn: async () => {
      if (!(await ensureSession())) throw new SocialError("Sign in with your wallet.", 401);
      return socialSend("/api/social/calls", {
        marketKey: key,
        outcome,
        side: sideName(market, outcome),
        thesis,
      });
    },
    onSuccess: () => {
      setThesis("");
      refresh();
    },
    onError: (error) => {
      if (error instanceof SocialError && error.status !== 401) toast.error(error.message);
    },
  });

  const roots = useMemo(() => {
    const list = [...(comments.data?.comments ?? []), ...older];
    const hold = holdersOnly || sort === "holders";
    const visible = hold ? list.filter((comment) => comment.holder) : list;
    const top = visible.filter(
      (comment) => !comment.parentId || !visible.some((item) => item.id === comment.parentId),
    );
    top.sort((a, b) => {
      if (sort === "newest") return b.createdAt - a.createdAt;
      return b.likes - a.likes || b.createdAt - a.createdAt;
    });
    return top;
  }, [comments.data, older, holdersOnly, sort]);

  const repliesOf = (id: string) => {
    const hold = holdersOnly || sort === "holders";
    return [...(comments.data?.comments ?? []), ...older].filter(
      (comment) => comment.parentId === id && (!hold || comment.holder),
    );
  };
  const badgeOf = (author: string): TraderBadge | undefined =>
    chain.data?.traders[author.toLowerCase()];
  const you = session.data?.address?.toLowerCase();
  const yourPosition = chain.data?.positions.find((row) => row.address === you);

  const tabs: Array<[Tab, string]> = [
    ["comments", `Comments (${dark ? 0 : (comments.data?.comments.length ?? 0)})`],
    ["calls", `Callouts (${dark ? 0 : (calls.data?.calls.length ?? 0)})`],
    ["holders", "Top holders"],
    ["positions", "Positions"],
    ["activity", "Activity"],
  ];

  return (
    <section className="mt-6">
      <div className="flex gap-4 overflow-x-auto border-b border-line text-sm" role="tablist">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`min-h-11 shrink-0 pb-2 ${tab === id ? "nav-underline font-semibold" : "text-muted"}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "comments" ? (
        <div className="mt-3 space-y-3">
          <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs text-muted">
            Beware of external links.
          </p>
          {dark ? (
            <p className="text-sm text-muted">Comments coming soon</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(["newest", "top", "holders"] as const).map((item) => (
                  <button
                    key={item}
                    className={`min-h-11 px-2 ${sort === item ? "font-semibold text-fg" : "text-muted"}`}
                    onClick={() => setSort(item)}
                  >
                    {item === "newest" ? "Newest" : item === "top" ? "Top" : "Holders-only"}
                  </button>
                ))}
                <label className="ml-auto inline-flex min-h-11 items-center gap-2 text-muted">
                  <input
                    type="checkbox"
                    checked={holdersOnly}
                    onChange={(event) => setHoldersOnly(event.target.checked)}
                  />
                  Holders
                </label>
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  postComment.mutate();
                }}
              >
                {replyTo ? (
                  <p className="mb-1 text-xs text-muted">
                    Replying{" "}
                    <button type="button" className="underline" onClick={() => setReplyTo(null)}>
                      cancel
                    </button>
                  </p>
                ) : null}
                <textarea
                  value={body}
                  maxLength={COMMENT_MAX}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder={
                    you ? "Comment with your wallet" : "Sign in with your wallet to comment"
                  }
                  className="h-20 w-full rounded-xl border border-line bg-surface p-3 text-sm"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    className="min-h-11 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-ink"
                    disabled={postComment.isPending}
                  >
                    {you ? "Post" : "Sign and post"}
                  </button>
                  {you ? (
                    <button
                      type="button"
                      className="min-h-11 px-2 text-xs text-muted"
                      onClick={() => {
                        void signOutSocial().then(refresh);
                      }}
                    >
                      Sign out {shortAddress(you)}
                    </button>
                  ) : null}
                  <span className="ml-auto text-xs text-faint tabular-nums">
                    {body.length}/{COMMENT_MAX}
                  </span>
                </div>
              </form>
              {roots.map((comment) => (
                <CommentCard
                  key={comment.id}
                  comment={comment}
                  replies={repliesOf(comment.id)}
                  badge={badgeOf(comment.author)}
                  badgeFor={badgeOf}
                  reporting={reporting}
                  onReply={() => {
                    setReplyTo(comment.id);
                    setTab("comments");
                  }}
                  onLike={async () => {
                    if (!(await ensureSession())) return;
                    try {
                      await socialSend("/api/social/comments/like", { id: comment.id });
                      refresh();
                    } catch (error) {
                      toast.error(
                        error instanceof SocialError ? error.message : "Couldn't like that.",
                      );
                    }
                  }}
                  onReport={async (reason) => {
                    if (!(await ensureSession())) return;
                    try {
                      await socialSend("/api/social/comments/report", { id: comment.id, reason });
                      setReporting(null);
                      toast.success("Reported.");
                    } catch (error) {
                      toast.error(
                        error instanceof SocialError ? error.message : "Couldn't report that.",
                      );
                    }
                  }}
                  setReporting={setReporting}
                />
              ))}
              {nextCursor ? (
                <button
                  className="min-h-11 text-sm text-glow"
                  onClick={() => {
                    void socialGet<{ comments: LiveComment[]; nextCursor: string | null }>(
                      `/api/social/comments?marketKey=${encodeURIComponent(key)}&limit=30&cursor=${encodeURIComponent(nextCursor)}`,
                    ).then((page) => {
                      setOlder((rows) => [...rows, ...page.comments]);
                      setNextCursor(page.nextCursor);
                    });
                  }}
                >
                  Older comments
                </button>
              ) : null}
              {!roots.length ? <p className="text-sm text-muted">No comments yet.</p> : null}
            </>
          )}
        </div>
      ) : null}

      {tab === "calls" ? (
        <div className="mt-3 space-y-3">
          {dark ? (
            <p className="text-sm text-muted">Comments coming soon</p>
          ) : (
            <>
              <form
                className="rounded-xl border border-line bg-surface p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  postCall.mutate();
                }}
              >
                <div className="flex gap-2">
                  {[0, 1].map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`min-h-11 flex-1 rounded-lg text-sm font-semibold ${outcome === item ? (item === 0 ? "bg-yes text-yes-fg" : "bg-no text-no-fg") : "border border-line"}`}
                      onClick={() => setOutcome(item)}
                    >
                      {sideWord(market, item)}
                    </button>
                  ))}
                </div>
                <textarea
                  value={thesis}
                  maxLength={THESIS_MAX}
                  onChange={(event) => setThesis(event.target.value)}
                  placeholder="Thesis"
                  className="mt-2 h-20 w-full rounded-xl border border-line bg-bg p-3 text-sm"
                />
                <div className="mt-2 flex items-center gap-2">
                  <button
                    className="min-h-11 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-ink"
                    disabled={postCall.isPending}
                  >
                    Post a call
                  </button>
                  <span className="ml-auto text-xs text-faint tabular-nums">
                    {thesis.length}/{THESIS_MAX}
                  </span>
                </div>
                <p className="mt-2 text-[10px] text-faint">
                  The price and block are snapshotted when you post. Not financial advice.
                </p>
              </form>
              {(calls.data?.calls ?? []).map((item) => (
                <Callout key={item.id} call={item} badge={badgeOf(item.author)} />
              ))}
              {!calls.data?.calls.length ? (
                <p className="text-sm text-muted">No calls on this market yet.</p>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {tab === "holders" ? (
        <HolderTable
          rows={chain.data?.holders ?? []}
          empty={
            chain.data?.indexed === false
              ? "Reading exchange history…"
              : chain.data?.chain === false
                ? "Couldn't read the chain."
                : "No holders yet."
          }
        />
      ) : null}
      {tab === "positions" ? (
        <div className="mt-3 space-y-3">
          {yourPosition ? (
            <p className="rounded-xl border border-line bg-surface p-3 text-sm">
              Your position{" "}
              <span className="font-semibold">
                {yourPosition.label} {yourPosition.sharesLabel} sh
              </span>{" "}
              <span
                className={
                  yourPosition.pnl >= 0 ? "font-semibold text-up" : "font-semibold text-down"
                }
              >
                {yourPosition.pnlLabel}
              </span>
            </p>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-faint">
                <tr>
                  <th>Trader</th>
                  <th>Side</th>
                  <th className="text-right">Avg</th>
                  <th className="text-right">PnL</th>
                </tr>
              </thead>
              <tbody>
                {(chain.data?.positions ?? []).map((row) => (
                  <tr key={row.address} className="border-t border-line">
                    <td className="py-2">
                      <Explorer address={row.address} href={row.explorer} />
                    </td>
                    <td>
                      {row.label} {row.sharesLabel} sh
                    </td>
                    <td className="text-right tabular-nums">{row.avgLabel}</td>
                    <td
                      className={`text-right tabular-nums ${row.pnl >= 0 ? "text-up" : "text-down"}`}
                    >
                      {row.pnlLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!chain.data?.positions.length ? (
              <p className="text-sm text-muted">
                {chain.data?.indexed === false
                  ? "Reading exchange history…"
                  : chain.data?.chain === false
                    ? "Couldn't read the chain."
                    : "No open positions."}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      {tab === "activity" ? (
        <ul className="mt-3 space-y-2 text-sm">
          {(chain.data?.activity ?? []).map((trade) => (
            <li
              key={trade.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2"
            >
              <span>
                <Explorer address={trade.address} href={trade.explorer} /> {trade.side}{" "}
                {trade.label}
              </span>
              <span className="tabular-nums text-muted">
                {trade.amountLabel} · {trade.priceLabel}
              </span>
            </li>
          ))}
          {!chain.data?.activity.length ? (
            <li className="text-muted">
              {chain.data?.indexed === false
                ? "Reading exchange history…"
                : chain.data?.chain === false
                  ? "Couldn't read the chain."
                  : "No trades yet."}
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

function Explorer({ address, href }: { address: string; href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-semibold hover:text-primary">
      {shortAddress(address)}
    </a>
  );
}

function Badge({ badge }: { badge?: TraderBadge }) {
  if (!badge) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[11px]">
      {badge.positionLabel ? (
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-semibold tabular-nums">
          {badge.positionLabel}
        </span>
      ) : (
        <span className="text-faint">No position</span>
      )}
      {badge.pnlLabel ? (
        <span
          className={`font-semibold tabular-nums ${(badge.pnl ?? 0) >= 0 ? "text-up" : "text-down"}`}
        >
          {badge.pnlLabel}
        </span>
      ) : null}
      {badge.allTimeLabel ? (
        <span className="rounded-full border border-line px-1.5 py-0.5 tabular-nums text-faint">
          {badge.allTimeLabel}
          {badge.winRateLabel ? ` · ${badge.winRateLabel}` : ""}
        </span>
      ) : null}
      <a
        href={badge.explorer}
        target="_blank"
        rel="noreferrer"
        className="text-glow hover:underline"
      >
        verify
      </a>
    </span>
  );
}

function CommentCard({
  comment,
  replies,
  badge,
  badgeFor,
  onReply,
  onLike,
  onReport,
  reporting,
  setReporting,
}: {
  comment: LiveComment;
  replies: LiveComment[];
  badge?: TraderBadge;
  badgeFor: (author: string) => TraderBadge | undefined;
  onReply: () => void;
  onLike: () => void;
  onReport: (reason: string) => void;
  reporting: string | null;
  setReporting: (id: string | null) => void;
}) {
  return (
    <article className="rounded-xl border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
        <Explorer
          address={comment.author}
          href={badge?.explorer ?? `https://elysium.kinetiq.xyz/explorer/address/${comment.author}`}
        />
        <Badge badge={badge} />
        {comment.holder && !badge?.positionLabel ? (
          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-semibold text-fg">
            {comment.holderSide} {comment.holderShares} sh
          </span>
        ) : null}
        <span className="ml-auto">{relativeTime(comment.createdAt)}</span>
      </div>
      <p className="mt-2 break-words">{comment.body}</p>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <button className="min-h-11 px-1" onClick={onLike}>
          {comment.liked ? "Liked" : "Like"} {comment.likes}
        </button>
        <button className="min-h-11 px-1 text-muted" onClick={onReply}>
          Reply
        </button>
        <button
          className="min-h-11 px-1 text-muted"
          onClick={() => setReporting(reporting === comment.id ? null : comment.id)}
        >
          Report
        </button>
      </div>
      {reporting === comment.id ? (
        <div className="mt-1 flex flex-wrap gap-2 text-xs">
          {["spam", "scam", "harassment"].map((reason) => (
            <button
              key={reason}
              className="min-h-11 rounded-lg border border-line px-2"
              onClick={() => onReport(reason)}
            >
              {reason}
            </button>
          ))}
        </div>
      ) : null}
      {replies.map((reply) => (
        <div key={reply.id} className="mt-3 border-l border-line pl-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
            <Explorer
              address={reply.author}
              href={
                badgeFor(reply.author)?.explorer ??
                `https://elysium.kinetiq.xyz/explorer/address/${reply.author}`
              }
            />
            <Badge badge={badgeFor(reply.author)} />
            <span>{relativeTime(reply.createdAt)}</span>
          </div>
          <p className="mt-1 break-words text-muted">{reply.body}</p>
        </div>
      ))}
    </article>
  );
}

function Callout({ call, badge }: { call: LiveCall; badge?: TraderBadge }) {
  const cents =
    call.entryPrice < 0.1
      ? (call.entryPrice * 100).toFixed(1)
      : String(Math.round(call.entryPrice * 100));
  return (
    <article className="rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Explorer address={call.author} href={call.explorer} />
        <Badge badge={badge} />
      </div>
      <p className="mt-2 text-sm break-words">{call.thesis}</p>
      <p className="mt-2 text-xs text-faint tabular-nums">
        Called {call.side.toUpperCase()} at {cents}¢{call.odds ? ` · ${call.odds.toFixed(2)}x` : ""}
        {call.blockNumber ? ` · block ${Number(call.blockNumber).toLocaleString("en-US")}` : ""}
        {call.verified ? "" : " · unverified"}
      </p>
      {call.changeLabel ? (
        <p
          className={`mt-1 text-sm font-semibold tabular-nums ${(call.changePct ?? 0) >= 0 ? "text-up" : "text-down"}`}
        >
          {call.changeLabel}
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted">Waiting on a price.</p>
      )}
      <p className="mt-2 text-[10px] text-faint">Not financial advice.</p>
    </article>
  );
}

function HolderTable({ rows, empty }: { rows: ChainView["holders"]; empty: string }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-faint">
          <tr>
            <th>Trader</th>
            <th>Side</th>
            <th className="text-right">PnL</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.address}-${row.label}`} className="border-t border-line">
              <td className="py-2">
                <Explorer address={row.address} href={row.explorer} />
              </td>
              <td>
                {row.label} {row.sharesLabel} sh
              </td>
              <td className={`text-right tabular-nums ${row.pnl >= 0 ? "text-up" : "text-down"}`}>
                {row.pnlLabel}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length ? <p className="text-sm text-muted">{empty}</p> : null}
    </div>
  );
}
