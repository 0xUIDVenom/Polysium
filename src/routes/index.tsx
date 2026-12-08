import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, TrendingUp } from "lucide-react";
import { Shell } from "@/components/shell";
import { MarketCard, LivePct } from "@/components/bits";
import { Crest } from "@/components/icons";
import { MatchChart } from "@/components/spark";
import { categoryLabel, compactUsd, getMarket, markets, type Market } from "@/lib/markets";
import { useBook } from "@/lib/book";

export const Route = createFileRoute("/")({ component: Home });

const featuredIds = ["harbor-north", "munich-madrid", "chicago-tampa"];
const gridIds = [
  "fusion-dates",
  "btc-window",
  "desk-exit",
  "harbor-north",
  "rook-major",
  "munich-madrid",
  "harbor-league",
  "nvda-perp",
  "chicago-tampa",
  "mentions-ai",
  "house-control",
  "fed-march",
];

const topics = [
  { id: "all", label: "Tous" },
  { id: "sports", label: "Sports" },
  { id: "crypto", label: "Crypto" },
  { id: "politics", label: "Politique" },
  { id: "economics", label: "FED" },
  { id: "tech", label: "Tech" },
  { id: "elections", label: "Élections" },
  { id: "culture", label: "Culture" },
];

function must(id: string) {
  const m = getMarket(id);
  if (!m) throw new Error(id);
  return m;
}

function Home() {
  const [topic, setTopic] = useState("all");
  const [spot, setSpot] = useState(0);
  const quotes = useBook((s) => s.quotes);
  useEffect(() => {
    const id = window.setInterval(() => setSpot((n) => (n + 1) % featuredIds.length), 8000);
    return () => window.clearInterval(id);
  }, []);
  const featured = must(featuredIds[spot] ?? featuredIds[0]);
  const grid = gridIds
    .map(must)
    .filter((m) => topic === "all" || m.category === topic);
  const news = ["house-control", "spring-score", "fed-march"].map(must);
  const hot = markets
    .filter((m) => m.hot)
    .slice(0, 5);

  return (
    <Shell>
      <section className="grid items-start gap-4 lg:grid-cols-12">
        <Featured market={featured} />
        <aside className="space-y-6 lg:col-span-4">
          <div>
            <h2 className="mb-3 text-sm font-semibold">Dernières nouvelles</h2>
            <ol className="space-y-3">
              {news.map((m, i) => {
                const o = m.outcomes[0];
                const px = o ? (quotes[o.id] ?? o.price) : 0;
                return (
                  <li key={m.id}>
                    <Link to="/market/$id" params={{ id: m.id }} className="flex items-start gap-3 text-sm">
                      <span className="text-faint">{i + 1}</span>
                      <span className="min-w-0 flex-1 leading-snug">{m.title}</span>
                      {o?.name === "Yes" || o?.name === "No" ? (
                        <span className={px >= 50 ? "text-up" : "text-down"}>{px >= 50 ? "Oui" : "Non"}</span>
                      ) : (
                        <LivePct value={px} className="font-semibold" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
          <div>
            <h2 className="mb-3 text-sm font-semibold">Sujets populaires</h2>
            <ol className="space-y-2">
              {hot.map((m, i) => (
                <li key={m.id}>
                  <Link to="/market/$id" params={{ id: m.id }} className="flex items-center gap-3 text-sm">
                    <span className="w-4 text-faint">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{m.tag}</span>
                    <span className="text-faint">{compactUsd(m.volume)}</span>
                    <TrendingUp className="size-3 text-down" />
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </section>
      <div className="mt-3 grid items-center gap-3 lg:grid-cols-12">
        <div className="flex items-center justify-between text-sm text-muted lg:col-span-8">
          <button
            onClick={() => setSpot((n) => (n + featuredIds.length - 1) % featuredIds.length)}
            className="inline-flex max-w-48 items-center gap-1 truncate"
          >
            <ChevronLeft className="size-4 shrink-0" />
            {must(featuredIds[(spot + featuredIds.length - 1) % featuredIds.length]).title}
          </button>
          <div className="flex gap-1">
            {featuredIds.map((id, i) => (
              <span key={id} className={`h-1 rounded-full ${i === spot ? "w-6 bg-fg" : "w-1.5 bg-line"}`} />
            ))}
          </div>
          <button
            onClick={() => setSpot((n) => (n + 1) % featuredIds.length)}
            className="inline-flex max-w-48 items-center gap-1 truncate"
          >
            {must(featuredIds[(spot + 1) % featuredIds.length]).title}
            <ChevronRight className="size-4 shrink-0" />
          </button>
        </div>
        <Link
          to="/c/$slug"
          params={{ slug: "sports" }}
          className="grid h-11 place-items-center rounded-full border border-line text-sm font-semibold lg:col-span-4"
        >
          Tout explorer
        </Link>
      </div>

      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Tous les marchés</h2>
        </div>
        <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto">
          {topics.map((t) => (
            <button
              key={t.id}
              onClick={() => setTopic(t.id)}
              className={`h-9 shrink-0 rounded-full px-4 text-sm font-medium ${
                topic === t.id ? "bg-fg text-bg" : "bg-surface text-muted"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {grid.slice(0, 7).map((m) => (
            <MarketCard key={m.id} market={m} />
          ))}
          {topic === "all" || topic === "sports" ? <Promo /> : null}
          {grid.slice(7).map((m) => (
            <MarketCard key={m.id} market={m} />
          ))}
          {grid.length === 0 ? <p className="text-sm text-muted">Aucun marché dans ce filtre.</p> : null}
        </div>
      </section>
    </Shell>
  );
}

function Featured({ market }: { market: Market }) {
  const quotes = useBook((s) => s.quotes);
  const [total, setTotal] = useState(21.5);
  const a = market.outcomes[0];
  const b = market.outcomes[1];
  if (!a || !b) return null;
  const pa = quotes[a.id] ?? a.price;
  const pb = quotes[b.id] ?? b.price;
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 lg:col-span-8">
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <p className="text-xs text-muted">
            {categoryLabel(market.category)} · {market.tag}
          </p>
          <Link to="/market/$id" params={{ id: market.id }} className="mt-1 block text-xl font-semibold">
            {a.name} vs. {b.name}
          </Link>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link to="/market/$id" params={{ id: market.id }} className="grid h-14 place-items-center rounded-lg bg-yes text-sm font-semibold text-yes-fg">
              {a.name.split(" ")[0]}
            </Link>
            <Link to="/market/$id" params={{ id: market.id }} className="grid h-14 place-items-center rounded-lg bg-no text-sm font-semibold text-no-fg">
              {b.name.split(" ")[0]}
            </Link>
          </div>
          <p className="mt-4 text-sm font-semibold">Écart</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <span className="grid h-11 place-items-center rounded-lg bg-surface-2 text-xs font-semibold">{a.name.split(" ")[0]} -1.5</span>
            <span className="grid h-11 place-items-center rounded-lg bg-surface-2 text-xs font-semibold">{b.name.split(" ")[0]} +1.5</span>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <p className="text-sm font-semibold">Total</p>
            <div className="flex items-center gap-2 text-sm">
              <button className="grid size-7 place-items-center rounded-md bg-surface-2" onClick={() => setTotal((n) => Math.round((n - 0.5) * 10) / 10)} aria-label="Moins">
                <ChevronLeft className="size-3" />
              </button>
              <span className="font-semibold tabular-nums">{total.toFixed(1)}</span>
              <span className="text-faint tabular-nums">{(total + 0.5).toFixed(0)}</span>
              <button className="grid size-7 place-items-center rounded-md bg-surface-2" onClick={() => setTotal((n) => Math.round((n + 0.5) * 10) / 10)} aria-label="Plus">
                <ChevronRight className="size-3" />
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <span className="grid h-11 place-items-center rounded-lg bg-surface-2 text-xs font-semibold">Plus de {total.toFixed(1)}</span>
            <span className="grid h-11 place-items-center rounded-lg bg-surface-2 text-xs font-semibold">Moins de {total.toFixed(1)}</span>
          </div>
          <p className="mt-4 text-xs text-faint">{compactUsd(market.volume)} Vol</p>
        </div>
        <div className="lg:col-span-7">
          <div className="flex justify-end">
            <span className="inline-flex items-center gap-1 text-xs text-down">
              <span className="live-pip size-1.5 rounded-full bg-down" /> S2
            </span>
          </div>
          <div className="mt-2 space-y-2 text-sm">
            <Score name={a.name} a={Math.max(1, Math.round(pa / 25))} b={0} />
            <Score name={b.name} a={Math.max(0, Math.round(pb / 30))} b={0} />
          </div>
          <MatchChart left={pa} right={pb} leftName={a.name.split(" ")[0]} rightName={b.name.split(" ")[0]} />
        </div>
      </div>
    </div>
  );
}

function Score({ name, a, b }: { name: string; a: number; b: number }) {
  return (
    <div className="flex items-center gap-2">
      <Crest name={name} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="w-5 text-center font-semibold tabular-nums">{a}</span>
      <span className="w-5 text-center text-faint tabular-nums">{b}</span>
    </div>
  );
}
function Promo() {
  return (
    <Link
      to="/c/$slug"
      params={{ slug: "sports" }}
      className="relative flex min-h-56 flex-col justify-end overflow-hidden rounded-2xl border border-line"
    >
      <img src="/art/stadium.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-bg/55" />
      <div className="relative p-4">
        <p className="text-2xl font-semibold leading-tight">
          Cotes et
          <br />
          pronostics
        </p>
        <p className="mt-1 text-sm text-info">Tournoi CS</p>
      </div>
    </Link>
  );
}
