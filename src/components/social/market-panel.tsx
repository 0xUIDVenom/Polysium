import { useEffect, useMemo, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import type { Market } from "@/lib/markets";
import { demoMode } from "@/lib/demo";
import { useDemoBook } from "@/lib/demo-book";
import { useAccount, useWalletClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { useActivity, useCalls, useComments, useHolders, useSocialRefresh } from "@/lib/social/hooks";
import { socialSource } from "@/lib/social/store";
import { listMarketComments, postMarketComment } from "@/lib/social/api";
import { commentMessage, shareOnX } from "@/lib/social/messages";
import { COMMENT_MAX, THESIS_MAX } from "@/lib/social/types";
import { CallCard, UserChip, handleOf } from "@/components/social/ui";

function sideOf(market: Market, outcome: number): "yes" | "no" | "up" | "down" {
  if (market.layout === "updown") return outcome === 0 ? "up" : "down";
  return outcome === 0 ? "yes" : "no";
}

export function MarketSocial({ market }: { market: Market }) {
  const calls = useCalls(market.id);
  const comments = useComments(market.id);
  const liveComments = useQuery({
    queryKey: ["live-comments", market.id],
    queryFn: () => listMarketComments({ data: market.id }),
    enabled: !demoMode,
  });
  const { address } = useAccount();
  const { data: wallet } = useWalletClient();
  const holders = useHolders(market.id);
  const activity = useActivity(market.id);
  const refresh = useSocialRefresh();
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const initial = new URLSearchParams(search).get("tab");
  const count = calls.data?.length ?? 0;
  const [tab, setTab] = useState(initial || "comments");
  const [picked, setPicked] = useState(Boolean(initial));
  useEffect(() => {
    if (picked) return;
    if (count > 0) {
      setTab("calls");
      setPicked(true);
    }
  }, [count, picked]);
  const [compose, setCompose] = useState(false);
  const [filter, setFilter] = useState<"holders" | "all">("holders");
  const [body, setBody] = useState("");
  const positions = useDemoBook((s) => s.positions);
  const held = positions.find((row) => row.marketId === market.id);
  const canCall = Boolean(held);

  useEffect(() => {
    const onCompose = () => setCompose(true);
    window.addEventListener("polysium:compose", onCompose);
    return () => window.removeEventListener("polysium:compose", onCompose);
  }, []);

  const liveList = liveComments.data?.comments ?? [];
  const commentCount = demoMode ? (comments.data?.length ?? 0) : liveList.length;
  const shown = useMemo(() => {
    const list = comments.data ?? [];
    return filter === "holders" ? list.filter((comment) => comment.holder || !comment.parentId) : list;
  }, [comments.data, filter]);

  const tabs = [
    ["calls", `Callouts (${count})`],
    ["comments", `Comments (${commentCount})`],
    ["holders", "Holders"],
    ["activity", "Activity"],
  ] as const;

  return (
    <section className="mt-6">
      <div className="flex gap-4 overflow-x-auto border-b border-line text-sm" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`shrink-0 pb-2 ${tab === id ? "nav-underline font-semibold" : "text-muted"}`} onClick={() => { setPicked(true); setTab(id); }}>
            {label}
          </button>
        ))}
      </div>
      {tab === "calls" ? (
        <div className="mt-3 space-y-3">
          <button
            className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink disabled:opacity-50"
            disabled={!canCall && demoMode}
            title={canCall || !demoMode ? undefined : "Buy YES or NO to call"}
            onClick={() => setCompose(true)}
          >
            Post a call
          </button>
          {(calls.data ?? []).map((call) => <CallCard key={call.id} call={call} />)}
          {!calls.data?.length ? <p className="text-sm text-muted">No calls on this market yet.</p> : null}
        </div>
      ) : null}
      {tab === "comments" ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button className={`min-h-11 px-2 ${filter === "holders" ? "font-semibold text-fg" : "text-muted"}`} onClick={() => setFilter("holders")}>Holders</button>
            <button className={`min-h-11 px-2 ${filter === "all" ? "font-semibold text-fg" : "text-muted"}`} onClick={() => setFilter("all")}>All</button>
            <button
              className="ml-auto min-h-11 rounded-lg border border-line px-3"
              onClick={() => shareOnX(market.title, `${window.location.origin}/market/${market.id}`)}
            >
              Share on X
            </button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void (async () => {
                if (!demoMode) {
                  if (!address || !wallet) {
                    toast.error("Connect a wallet to comment.");
                    return;
                  }
                  const message = commentMessage(market.id, "", body.trim());
                  const signature = await wallet.signMessage({ message });
                  const result = await postMarketComment({
                    data: { address, signature, marketId: market.id, body, holderSide: held ? "yes" : undefined },
                  });
                  if (result.error) {
                    toast.error(result.error);
                    return;
                  }
                  setBody("");
                  void liveComments.refetch();
                  return;
                }
                const result = socialSource().postComment({ marketId: market.id, body, holder: Boolean(held) });
                if (result.error) {
                  toast.error(result.error === "TOO_LONG" ? "Comment is too long." : result.error);
                  return;
                }
                setBody("");
                refresh();
              })();
            }}
          >
            <textarea value={body} maxLength={COMMENT_MAX} onChange={(event) => setBody(event.target.value)} placeholder={demoMode ? "Comment" : "Comment with your wallet"} className="h-20 w-full rounded-xl border border-line bg-surface p-3 text-sm" />
            <button className="mt-2 min-h-11 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-ink">Post</button>
          </form>
          {!demoMode && !liveComments.data?.configured ? <p className="text-sm text-muted">Comments need a database. None are stored in this preview.</p> : null}
          {(demoMode ? shown : liveList).filter((comment) => !comment.parentId).map((comment) => (
            <div key={comment.id} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
                <UserChip address={comment.author as `0x${string}`} xHandle={"xHandle" in comment ? comment.xHandle : null} />
                {"holderSide" in comment && comment.holderSide ? <span>holds {comment.holderSide}{comment.holderShares ? ` ${comment.holderShares}` : ""}</span> : null}
                {"createdAt" in comment && comment.createdAt ? <span>{new Date(comment.createdAt).toLocaleString()}</span> : null}
              </div>
              <p className="mt-1 break-words">{comment.body}</p>
              {(demoMode ? shown : liveList).filter((reply) => reply.parentId === comment.id).map((reply) => (
                <p key={reply.id} className="mt-2 border-l border-line pl-3 break-words text-muted">{reply.body}</p>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {tab === "holders" ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-faint"><tr><th>Trader</th><th>Side</th><th className="text-right">USD</th></tr></thead>
            <tbody>
              {(holders.data ?? []).map((row) => (
                <tr key={`${row.address}-${row.outcome}`} className="border-t border-line">
                  <td className="py-2">{handleOf(row.address)}</td>
                  <td>{row.outcome === 0 ? "YES" : "NO"}</td>
                  <td className="text-right tabular-nums">${Math.round(row.usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!holders.data?.length ? <p className="text-sm text-muted">No holders yet.</p> : null}
        </div>
      ) : null}
      {tab === "activity" ? (
        <ul className="mt-3 space-y-2 text-sm">
          {(activity.data ?? []).map((trade) => (
            <li key={trade.id} className="flex justify-between gap-2 border-b border-line py-2">
              <span>{handleOf(trade.address)} {trade.side}</span>
              <span className="tabular-nums">${trade.usd}</span>
            </li>
          ))}
          {!activity.data?.length ? <li className="text-muted">No trades yet.</li> : null}
        </ul>
      ) : null}
      {compose ? <Composer market={market} outcome={held?.outcome ?? 0} onClose={() => setCompose(false)} /> : null}
    </section>
  );
}

function Composer({ market, outcome, onClose }: { market: Market; outcome: number; onClose: () => void }) {
  const refresh = useSocialRefresh();
  const [thesis, setThesis] = useState("");
  const price = (market.outcomes[outcome]?.price ?? 50) / 100;
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-bg/70 p-4 sm:place-items-center" onClick={onClose}>
      <form
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          const result = socialSource().postCall({
            marketId: market.id,
            outcome,
            side: sideOf(market, outcome),
            entryPrice: price,
            thesis,
            sizeUsd: 25,
          });
          if (result.error === "RATE_LIMITED" && result.retryAt) {
            const ms = result.retryAt - Date.now();
            const h = Math.floor(ms / 3600000);
            const m = Math.floor((ms % 3600000) / 60000);
            toast.error(`Next call in ${h}h ${m}m`);
            return;
          }
          if (result.error) {
            toast.error(result.error === "TOO_LONG" ? "Thesis is too long." : result.error);
            return;
          }
          refresh();
          onClose();
        }}
      >
        <h2 className="text-lg font-semibold">Post a call</h2>
        <p className="mt-2 text-sm text-muted">Entry {(price * 100).toFixed(0)}¢ · {sideOf(market, outcome).toUpperCase()}</p>
        <textarea value={thesis} maxLength={THESIS_MAX} onChange={(event) => setThesis(event.target.value)} className="mt-3 h-28 w-full rounded-xl border border-line bg-bg p-3 text-sm" />
        <p className="mt-1 text-right text-xs text-faint tabular-nums">{thesis.length}/{THESIS_MAX}</p>
        <p className="text-[10px] text-faint">Not financial advice.</p>
        <div className="mt-3 flex gap-2">
          <button className="h-10 flex-1 rounded-lg bg-primary text-sm font-semibold text-primary-ink">Post</button>
          <button type="button" className="h-10 rounded-lg border border-line px-4 text-sm" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
