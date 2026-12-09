import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { Call, Profile } from "@/lib/social/types";
import { socialSource } from "@/lib/social/store";
import { callReturn, formatPct } from "@/lib/social/score";
import { useSocialRefresh } from "@/lib/social/hooks";

export function Avatar({ address, className = "size-8" }: { address: string; className?: string }) {
  const hue = address.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  return (
    <span
      aria-hidden
      className={`${className} inline-grid shrink-0 place-items-center rounded-full text-[10px] font-semibold text-white`}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 50% 42%), hsl(${(hue + 40) % 360} 45% 28%))` }}
    >
      {address.slice(2, 4).toUpperCase()}
    </span>
  );
}

export function handleOf(address: string) {
  return socialSource().profile(address)?.handle ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function UserChip({ address, xHandle }: { address: `0x${string}`; xHandle?: string | null }) {
  const profile = socialSource().profile(address);
  const name = xHandle ? `@${xHandle.replace(/^@/, "")}` : profile?.handle ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
  return (
    <Link to="/profile/$address" params={{ address }} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold hover:text-primary">
      <Avatar address={address} />
      <span className="truncate">{name}</span>
      {xHandle ? <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-glow">X</span> : null}
    </Link>
  );
}

export function BackingBadge({ call }: { call: Call }) {
  if (call.demo) return <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-glow">Demo</span>;
  return <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold">Conviction ×{call.conviction}</span>;
}

export function CallCard({ call, compact = false }: { call: Call; compact?: boolean }) {
  const refresh = useSocialRefresh();
  const ret = call.status === "open" ? null : callReturn(call.entryPrice, call.entryPrice, call.status);
  return (
    <article className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <UserChip address={call.author} />
        <BackingBadge call={call} />
      </div>
      <p className={`mt-2 text-sm ${compact ? "line-clamp-2" : ""}`}>{call.thesis}</p>
      <p className="mt-2 text-xs text-faint tabular-nums">
        {call.side.toUpperCase()} at {(call.entryPrice * 100).toFixed(0)}¢
        {call.status === "won" ? <span className="ml-2 font-semibold text-up">WON {formatPct(ret ?? 0)}</span> : null}
        {call.status === "lost" ? <span className="ml-2 font-semibold text-down">LOST −100%</span> : null}
      </p>
      <div className="mt-2 flex items-center gap-2 text-xs">
        <button
          className="rounded-lg bg-primary px-2 py-1 font-semibold text-primary-ink"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("polysium:ticket", { detail: { marketId: call.marketId, outcome: call.outcome, amount: 25, callId: call.id, entry: call.entryPrice } }));
          }}
        >
          Tail
        </button>
        <button
          className="rounded-lg border border-line px-2 py-1"
          onClick={() => {
            socialSource().like(call.id);
            refresh();
          }}
        >
          {call.likes}
        </button>
        <Link to="/call/$id" params={{ id: call.id }} className="text-muted hover:text-fg">Open</Link>
        <span className="ml-auto text-faint">{call.tails} tails</span>
      </div>
      <p className="mt-2 text-[10px] text-faint">Not financial advice.</p>
    </article>
  );
}

export function HotCallsCard() {
  const calls = socialSource().listCalls().filter((call) => Date.now() - call.createdAt < 6 * 3600000).sort((a, b) => b.tailedUsd - a.tailedUsd).slice(0, 3);
  if (!calls.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">Hot calls</h2>
      <div className="flex gap-2 overflow-x-auto lg:flex-col">
        {calls.map((call) => (
          <Link key={call.id} to="/call/$id" params={{ id: call.id }} className="min-w-52 rounded-xl border border-line bg-surface p-3 text-sm lg:min-w-0">
            <p className="line-clamp-2">{call.thesis}</p>
            <p className="mt-1 text-xs text-faint tabular-nums">{(call.entryPrice * 100).toFixed(0)}¢ · ${call.tailedUsd} tailed</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function TopCallersCard() {
  const rows = socialSource().callerBoard().filter((row) => row.score != null).slice(0, 5);
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">Top callers</h2>
      <ol className="space-y-2 text-sm">
        {rows.map((row) => (
          <li key={row.address} className="flex items-center justify-between">
            <Link to="/profile/$address" params={{ address: row.handle }} className="hover:text-primary">{row.handle}</Link>
            <span className="tabular-nums text-muted">{row.score}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const refresh = useSocialRefresh();
  const notes = socialSource().notifications();
  const unread = notes.filter((note) => !note.read).length;
  return (
    <div className="relative">
      <button aria-label="Notifications" className="relative grid size-10 place-items-center text-muted hover:text-fg" onClick={() => setOpen((value) => !value)}>
        <span aria-hidden className="text-lg">•</span>
        {unread ? <span className="absolute top-2 right-2 size-2 rounded-full bg-primary" /> : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[min(100vw-2rem,360px)] rounded-xl border border-line bg-surface p-2 text-sm">
          <div className="flex items-center justify-between px-2 py-1">
            <p className="font-semibold">Notifications</p>
            <button
              className="text-xs text-glow"
              onClick={() => {
                socialSource().markRead();
                refresh();
              }}
            >
              Mark all read
            </button>
          </div>
          <ul>
            {notes.map((note) => (
              <li key={note.id}>
                <a href={note.href} className={`block rounded-lg px-2 py-2 hover:bg-surface-2 ${note.read ? "text-muted" : ""}`} onClick={() => setOpen(false)}>
                  {note.text}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function LiveTicker() {
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("polysium.ticker") === "off");
  const trades = socialSource().activity().slice(0, 8);
  if (hidden || !trades.length) return null;
  return (
    <div className="hidden items-center gap-3 border-b border-line px-4 py-1 text-xs text-muted md:flex">
      <div className="no-scrollbar flex gap-4 overflow-x-auto">
        {trades.map((trade) => (
          <span key={trade.id} className="shrink-0 tabular-nums">{handleOf(trade.address)} {trade.side} ${trade.usd}</span>
        ))}
      </div>
      <button
        aria-label="Dismiss ticker"
        className="ml-auto"
        onClick={() => {
          window.localStorage.setItem("polysium.ticker", "off");
          setHidden(true);
        }}
      >
        ×
      </button>
    </div>
  );
}

export function profileOf(address: string): Profile | undefined {
  return socialSource().profile(address);
}
