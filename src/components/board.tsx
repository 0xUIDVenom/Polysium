import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bookmark, ChevronLeft, ChevronRight, Flame, Search } from "lucide-react";
import { categoryLabel, compactUsd, type Market } from "@/lib/markets";
import { AssetIcon } from "@/components/asset-icon";
import { PriceChart } from "@/components/price-chart";
import { useCatalog } from "@/lib/catalog";
import { HotCallsCard, TopCallersCard } from "@/components/social/ui";
import { categoryOpen, isKntqMarket, isLaunchListed } from "@/config/tiers";
import { sideQuotes } from "@/lib/outcome-side";
import { LastTrades } from "@/components/last-trades";
import { Hip4Badge } from "@/components/hip4-mirror";

const savedKey = "polysium-saved";

function useSaved() {
  const [saved, setSaved] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem(savedKey) || "[]") as string[];
    } catch {
      return [];
    }
  });
  function toggle(id: string) {
    setSaved((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      localStorage.setItem(savedKey, JSON.stringify(next));
      return next;
    });
  }
  return { saved, toggle };
}

function cents(price: number) {
  return price < 10 ? price.toFixed(1) : String(Math.round(price));
}

export function DenseCard({ market }: { market: Market }) {
  const nav = useNavigate();
  const { saved, toggle } = useSaved();
  const open = () => void nav({ to: "/market/$id", params: { id: market.id } });
  const layout = market.layout ?? (market.outcomes.length > 2 ? "multi" : "binary");
  const change = (market.outcomes[0]?.price ?? 0) - (market.outcomes[0]?.history[0] ?? market.outcomes[0]?.price ?? 0);

  return (
    <article className="card-lift flex min-h-52 min-w-0 flex-col rounded-xl border border-line bg-surface p-3">
      <button onClick={open} className="text-left">
        <div className="flex min-w-0 items-start gap-2">
          <AssetIcon market={market} className="size-8" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[13px] leading-snug font-semibold">{market.title}</span>
            {isKntqMarket(market) ? <span className="mt-1 block text-xs text-muted">KNTQ · Elysium</span> : null}
          </span>
          {layout === "updown" ? <Gauge value={market.outcomes[0]?.price ?? 50} /> : null}
        </div>
      </button>
      <Hip4Badge market={market} />
      <div className="mt-3 flex-1">
        {layout === "updown" ? (
          <div className="grid grid-cols-2 gap-2">
            <button onClick={open} className="btn-yes h-10 bg-yes text-sm font-semibold text-yes-fg">Up</button>
            <button onClick={open} className="btn-no h-10 bg-no text-sm font-semibold text-no-fg">Down</button>
          </div>
        ) : layout === "sports" ? (
          <div>
            <ul className="space-y-1.5">
              {market.outcomes.map((outcome) => (
                <li key={outcome.id} className="flex items-center gap-2 text-[13px]">
                  <Crest name={outcome.name} />
                  <span className="min-w-0 flex-1 truncate">{outcome.name}</span>
                  <span className="tabular-nums text-muted">{Math.round(outcome.price)}%</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {market.outcomes.map((outcome) => (
                <button key={outcome.id} onClick={open} className="btn-chip h-8 truncate bg-surface-2 px-1 text-[11px] font-semibold">
                  {outcome.name === "Draw" ? "DRAW" : outcome.name.split(" ")[0]}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {market.outcomes.slice(0, 4).map((outcome) => (
              <li key={outcome.id} className="grid grid-cols-[minmax(0,1fr)_2.5rem_2.4rem_2.4rem] items-center gap-1">
                <span className="truncate text-[13px] text-muted">{outcome.name}</span>
                <span className="text-right text-[13px] font-semibold text-fg tabular-nums">{Math.round(outcome.price)}%</span>
                <button onClick={open} className="btn-yes h-7 bg-yes text-[11px] font-semibold text-yes-fg">Yes</button>
                <button onClick={open} className="btn-no h-7 bg-no text-[11px] font-semibold text-no-fg">No</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-faint">
        <span className="inline-flex items-center gap-1 tabular-nums">
          {market.live ? <span className="live-pip size-1.5 rounded-full bg-down" /> : null}
          {compactUsd(market.volume)} Vol
        </span>
        <span className={`tabular-nums ${change >= 0 ? "text-up" : "text-down"}`}>
          {change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(1)}
        </span>
        <button aria-label={saved.includes(market.id) ? "Remove bookmark" : "Save market"} onClick={() => toggle(market.id)} className="text-faint hover:text-fg">
          <Bookmark className={`size-4 ${saved.includes(market.id) ? "fill-current text-fg" : ""}`} />
        </button>
      </div>
    </article>
  );
}

export function HomeBoard() {
  const catalog = useCatalog();
  const markets = catalog.markets.filter((market) => {
    if (isLaunchListed(market)) return true;
    if (market.category === "crypto" || market.category === "sports") return categoryOpen(market.category);
    return false;
  });
  const [topic, setTopic] = useState("all");
  const [feature, setFeature] = useState(0);
  const [query, setQuery] = useState("");
  const special = markets.filter((market) => market.layout === "sports" || market.layout === "multi" || market.id.startsWith("btc")).slice(0, 5);
  const featuredPool = special.length ? special : markets.slice(0, 2);
  const featured = featuredPool[feature % Math.max(1, featuredPool.length)];
  const chips = ["all", ...Array.from(new Set(markets.map((market) => market.category)))];
  const grid = markets.filter((market) => {
    if (topic !== "all" && market.category !== topic) return false;
    if (!query.trim()) return true;
    return market.title.toLowerCase().includes(query.trim().toLowerCase());
  });
  const news = [...markets].sort((a, b) => b.volume - a.volume).slice(0, 4);
  const topics = chips.filter((chip) => chip !== "all").slice(0, 5).map((slug) => ({
    slug,
    volume: markets.filter((market) => market.category === slug).reduce((sum, market) => sum + market.volume, 0),
  }));

  if (catalog.status === "unconfigured" || (catalog.status === "ready" && markets.length === 0)) {
    return (
      <div>
        <div className="rounded-xl border border-line px-4 py-16 text-center">
          <h1 className="text-2xl font-semibold">Launching soon</h1>
          <p className="mt-2 text-sm text-muted">Markets show up here after they exist on Elysium.</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <LastTrades variant="strip" />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        {featured ? <Featured market={featured} index={feature} total={featuredPool.length} onPrev={() => setFeature((n) => (n + featuredPool.length - 1) % featuredPool.length)} onNext={() => setFeature((n) => (n + 1) % featuredPool.length)} pool={featuredPool} /> : <div className="shimmer h-80 rounded-xl" />}
        <aside className="space-y-4">
          <div className="hidden space-y-4 lg:block">
            <HotCallsCard />
            <TopCallersCard />
          </div>
          <section>
            <h2 className="mb-2 text-sm font-semibold">Breaking</h2>
            <ol className="space-y-2">
              {news.map((market, index) => {
                const delta = (market.outcomes[0]?.price ?? 0) - (market.outcomes[0]?.history[0] ?? 0);
                return (
                  <li key={market.id}>
                    <Link to="/market/$id" params={{ id: market.id }} className="flex gap-2 text-[13px] leading-snug hover:text-primary">
                      <span className="text-faint tabular-nums">{index + 1}</span>
                      <span className="min-w-0 flex-1 line-clamp-2">{market.title}</span>
                      <span className={`shrink-0 tabular-nums ${delta >= 0 ? "text-up" : "text-down"}`}>
                        {Math.round(market.outcomes[0]?.price ?? 0)}% {delta >= 0 ? "▲" : "▼"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold">Popular topics</h2>
            <ul className="space-y-2 text-[13px]">
              {topics.map((item) => (
                <li key={item.slug} className="flex items-center justify-between">
                  <button onClick={() => setTopic(item.slug)} className="capitalize hover:text-primary">{item.slug}</button>
                  <span className="inline-flex items-center gap-1 text-faint tabular-nums">
                    <Flame className="size-3.5 text-down" /> {compactUsd(item.volume)}
                  </span>
                </li>
              ))}
            </ul>
            <Link to="/" className="mt-3 flex h-9 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-ink">
              Explore all
            </Link>
          </section>
        </aside>
      </div>
      <div className="mt-6 lg:hidden">
        <HotCallsCard />
      </div>
      <div className="mt-8 mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">All markets</h2>
        <Link to="/rounds" className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-semibold text-fg">
          5-minute rounds
        </Link>
        <div className="flex items-center gap-2 text-faint">
          <Search className="size-4" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Filter markets" placeholder="Filter" className="h-8 w-28 bg-transparent text-sm outline-none" />
        </div>
      </div>
      <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto">
        {chips.map((chip) => (
          <button key={chip} onClick={() => setTopic(chip)} className={`h-8 shrink-0 rounded-full px-3 text-sm capitalize ${topic === chip ? "bg-fg text-bg" : "bg-surface text-muted"}`}>
            {chip === "all" ? "All" : chip}
          </button>
        ))}
      </div>
      {catalog.status === "loading" ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="shimmer h-52 rounded-xl" />)}</div>
      ) : null}
      {catalog.status === "error" ? (
        <div className="rounded-xl border border-line px-4 py-10 text-center">
          <p>Couldn't load markets.</p>
          <button className="mt-3 h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink" onClick={() => catalog.refetch()}>Retry</button>
        </div>
      ) : null}
      {catalog.status === "ready" ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {grid.map((market) => <DenseCard key={market.id} market={market} />)}
        </div>
      ) : null}
    </div>
  );
}

function Featured({
  market,
  index,
  total,
  onPrev,
  onNext,
  pool,
}: {
  market: Market;
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  pool: Market[];
}) {
  const nav = useNavigate();
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs text-muted">{isKntqMarket(market) ? "KNTQ · Elysium" : `${categoryLabel(market.category)} · ${market.tag}`}</p>
      <div className="mt-2 grid gap-4 lg:grid-cols-2">
        <div>
          <button onClick={() => void nav({ to: "/market/$id", params: { id: market.id } })} className="text-left text-2xl font-semibold tracking-tight">
            {market.title}
          </button>
          <Hip4Badge market={market} />
          <div className="mt-4 space-y-2">
            {market.outcomes.slice(0, 4).map((outcome) => (
              <div key={outcome.id} className="grid grid-cols-[minmax(0,1fr)_3rem_4.5rem_4.5rem] items-center gap-2">
                <span className="truncate text-sm">{outcome.name}</span>
                <span className="text-right text-sm font-semibold tabular-nums">{Math.round(outcome.price)}%</span>
                <button onClick={() => void nav({ to: "/market/$id", params: { id: market.id } })} className="btn-yes h-9 bg-yes text-sm font-semibold text-yes-fg">
                  Yes {cents(sideQuotes(market.outcomes, outcome).yes.price)}¢
                </button>
                <button onClick={() => void nav({ to: "/market/$id", params: { id: market.id } })} className="btn-no h-9 bg-no text-sm font-semibold text-no-fg">
                  No {cents(sideQuotes(market.outcomes, outcome).no.price)}¢
                </button>
              </div>
            ))}
          </div>
        </div>
        <PriceChart series={market.outcomes.slice(0, 3).map((outcome) => ({ name: outcome.name, data: outcome.history }))} height={220} />
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-muted">
        <span className="tabular-nums">{compactUsd(market.volume)} Vol</span>
        <span className="inline-flex items-center gap-2">
          <button aria-label="Previous market" onClick={onPrev} className="grid size-7 place-items-center rounded-full border border-line"><ChevronLeft className="size-4" /></button>
          <span className="flex gap-1">{Array.from({ length: total }).map((_, i) => <span key={i} className={`size-1.5 rounded-full ${i === index % total ? "bg-fg" : "bg-line"}`} />)}</span>
          <button aria-label="Next market" onClick={onNext} className="grid size-7 place-items-center rounded-full border border-line"><ChevronRight className="size-4" /></button>
          <span className="max-w-40 truncate">{pool[(index + 1) % total]?.title}</span>
        </span>
      </div>
    </section>
  );
}

function Gauge({ value }: { value: number }) {
  const offset = 50 - Math.max(0, Math.min(100, value)) / 2;
  return (
    <span className="ml-auto shrink-0">
      <svg viewBox="0 0 36 22" className="h-8 w-12" aria-hidden>
        <path d="M3 19a15 15 0 0 1 30 0" fill="none" stroke="#262a34" strokeWidth="3" />
        <path d="M3 19a15 15 0 0 1 30 0" fill="none" stroke="#8b9cff" strokeWidth="3" strokeDasharray="50" strokeDashoffset={offset} />
      </svg>
    </span>
  );
}

function Crest({ name }: { name: string }) {
  const letters = name.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase();
  return <span className="grid size-5 place-items-center rounded-full bg-surface-2 text-[9px] font-semibold">{letters}</span>;
}
