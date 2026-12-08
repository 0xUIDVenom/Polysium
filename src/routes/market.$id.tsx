import { useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { ProbabilityChart, Spark } from "@/components/spark";
import { TradeTicket } from "@/components/trade";
import { LivePct } from "@/components/bits";
import { categoryLabel, compactUsd, money } from "@/lib/markets";
import { useBook } from "@/lib/book";
import { useCatalog } from "@/lib/catalog";

export const Route = createFileRoute("/market/$id")({ component: MarketPage });

const eventRanges = ["1H", "6H", "1D", "1W", "1M", "All"] as const;
const perpRanges = ["En direct", "1H", "1D", "1W", "1M", "3M", "1Y", "Tout"] as const;

function takeFor(label: string) {
  if (label === "1H" || label === "En direct") return 8;
  if (label === "6H" || label === "1D") return 14;
  if (label === "1J" || label === "1W") return 20;
  return 32;
}

function MarketPage() {
  const { id } = Route.useParams();
  return (
    <Shell>
      <MarketBody id={id} />
    </Shell>
  );
}

function MarketBody({ id }: { id: string }) {
  const catalog = useCatalog();
  const market = catalog.get(id);
  if (catalog.status === "loading") {
    return <div className="h-80 animate-pulse rounded-xl bg-surface" />;
  }
  if (!market) {
    return (
      <div>
        <p className="text-muted">That contract is not on the board.</p>
        <Link to="/" className="mt-4 inline-block text-primary">
          Back to markets
        </Link>
      </div>
    );
  }
  const quotes = useBook((s) => s.quotes);
  const [range, setRange] = useState<string>("All");
  const [outcomeId, setOutcomeId] = useState(market.outcomes[0]?.id ?? "");
  const [side, setSide] = useState<"yes" | "no" | "long" | "short">(market.kind === "perp" ? "long" : "yes");
  const [note, setNote] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const take = takeFor(range);
  const related = catalog.markets.filter((m) => m.kind !== "perp" && m.category === market.category && m.id !== market.id).slice(0, 4);
  const perps: typeof catalog.markets = [];

  let chart: ReactNode;
  if (market.kind === "perp" && market.perp) {
    const px = quotes[`perp:${market.id}`] ?? market.perp.price;
    chart = <Spark data={[...market.perp.history.slice(-take, -1), px]} tone="info" height={320} axis />;
  } else if (market.outcomes.length > 1) {
    chart = (
      <ProbabilityChart
        height={340}
        series={market.outcomes.slice(0, 4).map((o) => ({
          key: o.id,
          name: o.name,
          data: [...o.history.slice(-take, -1), quotes[o.id] ?? o.price],
        }))}
      />
    );
  } else {
    const o = market.outcomes[0];
    const px = o ? (quotes[o.id] ?? o.price) : 0;
    chart = <Spark data={o ? [...o.history.slice(-take, -1), px] : []} tone="up" height={280} axis />;
  }

  const headPx =
    market.kind === "perp" && market.perp
      ? quotes[`perp:${market.id}`] ?? market.perp.price
      : quotes[market.outcomes[0]?.id ?? ""] ?? market.outcomes[0]?.price ?? 0;
  const perpChange =
    market.perp && market.perp.history[0]
      ? ((Number(headPx) - market.perp.history[0]) / market.perp.history[0]) * 100
      : 0;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <article className="lg:col-span-8">
        <p className="text-sm text-muted">
          <Link to="/c/$slug" params={{ slug: market.category }} className="hover:text-fg">
            {categoryLabel(market.category)}
          </Link>
          <span> · {market.tag}</span>
          {market.live ? <span className="ml-2 text-down">Live</span> : null}
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{market.title}</h1>
        {market.kind === "perp" && market.perp ? (
          <p className="mt-3 text-3xl font-semibold tabular-nums">
            ${Number(headPx).toFixed(2)}{" "}
            <span className={`text-lg ${perpChange >= 0 ? "text-up" : "text-down"}`}>
              {perpChange >= 0 ? "" : ""}
              {perpChange.toFixed(2)} ({perpChange.toFixed(2)}%)
            </span>
          </p>
        ) : null}
        <div className="mt-4">{chart}</div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-faint">
            {compactUsd(market.volume)} vol. · {market.closes}
          </p>
          <div className="flex flex-wrap gap-1">
            {(market.kind === "perp" ? perpRanges : eventRanges).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`h-8 rounded-md px-2 text-xs font-semibold ${range === r ? "bg-fg text-bg" : "text-muted"}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        {market.kind === "event" ? (
          <ul className="mt-4 divide-y divide-line">
            {market.outcomes.map((o) => {
              const px = quotes[o.id] ?? o.price;
              const no = Math.max(1, 100 - px);
              return (
                <li key={o.id} className="flex flex-wrap items-center gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{o.name}</p>
                    <p className="text-xs text-faint">{compactUsd(market.volume / market.outcomes.length)} vol.</p>
                  </div>
                  <LivePct value={px} className="text-2xl font-semibold" />
                  <button
                    onClick={() => {
                      setOutcomeId(o.id);
                      setSide("yes");
                    }}
                    className="h-10 rounded-lg bg-yes px-3 text-sm font-semibold text-yes-fg"
                  >
                    Buy {Math.round(px)}¢
                  </button>
                  <button
                    onClick={() => {
                      setOutcomeId(o.id);
                      setSide("no");
                    }}
                    className="h-10 rounded-lg bg-no px-3 text-sm font-semibold text-no-fg"
                  >
                    Buy {Math.round(no)}¢
                  </button>
                </li>
              );
            })}
          </ul>
        ) : market.perp ? (
          <dl className="mt-6 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <Stat k="Mark" v={`$${Number(headPx).toFixed(2)}`} />
            <Stat k="Oracle" v={`$${(Number(headPx) * 1.002).toFixed(2)}`} />
            <Stat k="Variation 24h" v={`${perpChange.toFixed(2)}%`} tone={perpChange >= 0 ? "up" : "down"} />
            <Stat k="Volume 24h" v={money(market.volume, 0)} />
            <Stat k="Open interest" v={money(market.volume * 0.27, 0)} />
            <Stat k="Funding" v="-0.0047%" />
          </dl>
        ) : null}
        <section className="mt-8">
          <h2 className="text-sm font-semibold">Rules</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{market.blurb}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            One winning share redeems 1 unit of collateral. Losing shares redeem 0. Fees default to 0 and are set by the admin. The resolver is an admin address, intended to be a Safe.
          </p>
          <h2 className="mt-6 text-sm font-semibold">Resolution source</h2>
          {market.resolutionSource ? (
            <a className="mt-2 block text-sm break-all text-primary" href={market.resolutionSource} target="_blank" rel="noreferrer">
              {market.resolutionSource}
            </a>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Demo book. On Elysium testnet each market stores a resolver address and a source URL. This preview market has no onchain source yet.
            </p>
          )}
        </section>
        {market.kind === "perp" ? (
          <section className="mt-8">
            <h2 className="text-sm font-semibold">Commentaires</h2>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!note.trim()) return;
                setNotes((n) => [note.trim(), ...n]);
                setNote("");
              }}
            >
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ajouter un commentaire…"
                className="h-11 flex-1 rounded-xl border border-line bg-surface px-3 text-sm outline-none"
              />
              <button className="h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink">Publier</button>
            </form>
            {notes.length === 0 ? (
              <p className="mt-6 text-center text-sm text-faint">Aucun commentaire</p>
            ) : (
              <ul className="mt-4 space-y-2">
                {notes.map((n, i) => (
                  <li key={i} className="rounded-xl border border-line px-3 py-2 text-sm">
                    {n}
                  </li>
                ))}
              </ul>
            )}
            <h2 className="mt-8 text-sm font-semibold">Plus de perps</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {perps.map((m) => (
                <Link key={m.id} to="/market/$id" params={{ id: m.id }} className="rounded-xl border border-line px-3 py-3 text-sm hover:bg-surface">
                  <span className="font-semibold">{m.perp?.symbol}</span>
                  <span className="ml-2 text-muted">{m.title}</span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </article>
      <div className="space-y-3 lg:col-span-4">
        <TradeTicket market={market} outcomeId={outcomeId} side={side} onOutcome={setOutcomeId} onSide={setSide} />
        {related.length > 0 ? (
          <ul className="space-y-2">
            {related.map((m) => (
              <li key={m.id}>
                <Link
                  to="/market/$id"
                  params={{ id: m.id }}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-sm hover:bg-surface-2"
                >
                  <span className="line-clamp-2">{m.title}</span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {m.kind === "perp" && m.perp ? `$${m.perp.price.toFixed(0)}` : `${m.outcomes[0]?.price ?? "—"}%`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: "up" | "down" }) {
  return (
    <div>
      <dt className="text-xs text-faint">{k}</dt>
      <dd className={`mt-1 font-semibold tabular-nums ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""}`}>{v}</dd>
    </div>
  );
}
