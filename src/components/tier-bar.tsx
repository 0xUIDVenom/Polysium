import { useState } from "react";
import { launchOpenNote, launchOpenNoteMobile, plannedKntqCount, TIERS, type Tier } from "@/config/tiers";
import { chainTarget, exchangeConfigured } from "@/lib/chains";
import { useCatalog } from "@/lib/catalog";
import { formatQuote, useTierStats, type TierStats } from "@/lib/tier-stats";
import deployed from "../../public/deployments/99901.json";

const vaultLive = import.meta.env.VITE_VAULT_FEES_LIVE === "true";

export function TierBar() {
  const query = useTierStats();
  const catalog = useCatalog();
  const [open, setOpen] = useState(false);
  const current = TIERS.find((tier) => tier.live) ?? TIERS[0];
  const next = TIERS.find((tier) => tier.id === (current?.id ?? 0) + 1) ?? null;
  const hypeLive = chainTarget === "mainnet" && exchangeConfigured && current?.id === 0;
  const plannedKntq = plannedKntqCount(deployed.planned);
  const hypeNote = hypeLive && catalog.status === "ready" ? launchOpenNote(catalog.markets, plannedKntq) : "";
  const hypeNoteMobile = hypeLive && catalog.status === "ready" ? launchOpenNoteMobile(catalog.markets, plannedKntq) : "";
  const stats = query.data;
  const progress = stats?.status === "ready" && next ? bothProgress(stats.tvl, stats.volume, next) : null;

  return (
    <div className="border-t border-line bg-bg">
      <div className="mx-auto hidden h-11 max-w-7xl items-center gap-3 px-4 text-xs md:flex">
        <p className="shrink-0 font-semibold text-fg">Tier {current?.id} · {current?.name}{hypeLive ? " live" : ""}</p>
        <Track pct={progress?.pct ?? 0} text={valuetext(stats, next, progress)} loading={query.isPending} />
        <p className="min-w-0 truncate text-muted">{label(stats, next, query.isPending)}</p>
        <p className="shrink-0 text-faint">{vaultLive ? "Vault fees: live read is not wired" : "Vault fees: coming later"}</p>
        <button className="ml-auto min-h-11 shrink-0 px-2 font-semibold text-glow" onClick={() => setOpen(true)}>How tiers work</button>
      </div>
      <button className="flex h-11 w-full items-center gap-2 overflow-hidden px-4 text-left text-xs md:hidden" onClick={() => setOpen(true)}>
        <span className="shrink-0 font-semibold whitespace-nowrap">Tier {current?.id}{hypeLive ? " · HYPE live" : ""}</span>
        <Track pct={progress?.pct ?? 0} text={valuetext(stats, next, progress)} loading={query.isPending} />
        <span className="shrink-0 whitespace-nowrap text-muted">{hypeNoteMobile || (query.isPending ? "" : progress ? `${Math.round(progress.pct)}%` : "—")}</span>
      </button>
      {hypeNote ? <p className="mx-auto hidden max-w-7xl px-4 pb-2 text-xs text-muted md:block">{hypeNote}</p> : null}
      {open ? <Sheet onClose={() => setOpen(false)} stats={stats} pending={query.isPending} onRetry={() => void query.refetch()} /> : null}
    </div>
  );
}

function Track({ pct, text, loading }: { pct: number; text: string; loading: boolean }) {
  return (
    <div
      className="h-1 min-w-16 flex-1 overflow-hidden rounded-full sm:w-40 sm:flex-none"
      style={{ background: "#1B1F2B" }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={loading ? undefined : Math.round(pct)}
      aria-valuetext={text}
    >
      <div className="h-full motion-reduce:transition-none" style={{ width: loading ? "0%" : `${pct}%`, background: "#8B9CFF" }} />
    </div>
  );
}

function label(stats: TierStats | undefined, next: Tier | null, pending: boolean) {
  if (pending || !stats) return "Loading tier data";
  if (stats.status !== "ready") return "Tier data unavailable";
  if (!next) return `${formatQuote(stats.tvl, stats.decimals)} TVL · ${formatQuote(stats.volume, stats.decimals)} volume`;
  return `${formatQuote(stats.tvl, stats.decimals)} TVL · ${formatQuote(stats.volume, stats.decimals)} volume → Tier ${next.id}`;
}

function valuetext(stats: TierStats | undefined, next: Tier | null, progress: { tvlPct: number; volPct: number; pct: number } | null) {
  if (!stats) return "Loading tier data";
  if (stats.status !== "ready" || !next || !progress) return "Tier data unavailable";
  return `TVL ${formatQuote(stats.tvl, stats.decimals)} of ${formatQuote(next.tvl, stats.decimals)}. Volume ${formatQuote(stats.volume, stats.decimals)} of ${formatQuote(next.volume, stats.decimals)}. Both are required.`;
}

function bothProgress(tvl: bigint, volume: bigint, next: Tier) {
  const tvlPct = next.tvl === 0n ? 1 : Math.min(1, Number(tvl) / Number(next.tvl));
  const volPct = next.volume === 0n ? 1 : Math.min(1, Number(volume) / Number(next.volume));
  return { tvlPct: tvlPct * 100, volPct: volPct * 100, pct: Math.min(tvlPct, volPct) * 100 };
}

function Sheet({ onClose, stats, pending, onRetry }: { onClose: () => void; stats: TierStats | undefined; pending: boolean; onRetry: () => void }) {
  const next = TIERS[1];
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-bg/70 sm:items-center sm:justify-center" onClick={onClose}>
      <div className="max-h-[80vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 sm:max-w-lg sm:rounded-2xl" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="How tiers work">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">How tiers work</h2>
          <button className="min-h-11 px-3 text-sm" onClick={onClose}>Close</button>
        </div>
        <p className="mt-2 text-sm text-muted">Tier 0, HYPE, is open. Crypto is Tier 1 and Sports is Tier 2. Each later tier needs both the TVL and the volume targets. The two numbers are shown separately. Reaching them does not create markets. The owner confirms the tier, then creates and seeds each market.</p>
        <ul className="mt-3 space-y-2 text-sm">
          {TIERS.map((tier) => (
            <li key={tier.id} className="rounded-xl border border-line px-3 py-2">
              <p className="font-semibold">Tier {tier.id} · {tier.name}{tier.live ? " · open" : " · locked"}</p>
              <p className="text-muted">TVL {formatQuote(tier.tvl, 6)} and volume {formatQuote(tier.volume, 6)}</p>
            </li>
          ))}
        </ul>
        {next && stats?.status === "ready" ? (
          <p className="mt-3 text-sm text-muted">Now: {formatQuote(stats.tvl, stats.decimals)} TVL and {formatQuote(stats.volume, stats.decimals)} volume. Next targets: {formatQuote(next.tvl, stats.decimals)} and {formatQuote(next.volume, stats.decimals)}.</p>
        ) : null}
        {pending ? <div className="mt-3 h-8 animate-pulse rounded-lg bg-surface-2" /> : null}
        {stats && stats.status !== "ready" && !pending ? (
          <button className="mt-3 min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink" onClick={onRetry}>Retry</button>
        ) : null}
        <p className="mt-3 text-sm text-faint">Vault fees: coming later</p>
      </div>
    </div>
  );
}

export function tierGate(stats: TierStats | undefined, tier: Tier) {
  if (!stats || stats.status !== "ready") return null;
  return bothProgress(stats.tvl, stats.volume, tier);
}
