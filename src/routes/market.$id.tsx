import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TradeTicket } from "@/components/trade";
import { PriceChart } from "@/components/price-chart";
import { AssetIcon } from "@/components/asset-icon";
import { categoryLabel, compactUsd, type Market } from "@/lib/markets";
import { useCatalog } from "@/lib/catalog";
import { demoMode } from "@/lib/demo";
import { useDemoBook } from "@/lib/demo-book";
import { useSignedQuote } from "@/lib/use-signed-quote";

const ranges = ["1H", "6H", "1D", "1W", "1M", "ALL"] as const;

export const Route = createFileRoute("/market/$id")({
  head: () => ({
    meta: [
      { title: "Market · Polysium" },
      { name: "description", content: "The prediction market for Elysium." },
    ],
  }),
  component: () => {
    const { id } = Route.useParams();
    return (
      <Shell>
        <MarketBody id={id} />
      </Shell>
    );
  },
});

function MarketBody({ id }: { id: string }) {
  const catalog = useCatalog();
  const market = catalog.get(id);
  const [outcomeId, setOutcomeId] = useState("");
  const [range, setRange] = useState<(typeof ranges)[number]>("ALL");
  const [tab, setTab] = useState<"rules" | "context">("rules");
  const [bookOpen, setBookOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [spot, setSpot] = useState<number | null>(null);
  useEffect(() => {
    if (market) {
      document.title = `${market.title} · Polysium`;
      setOutcomeId((current) => current || market.outcomes[0]?.id || "");
      setSpot(market.spot ?? null);
    }
  }, [market]);
  useEffect(() => {
    if (market?.layout !== "updown") return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      setSpot((value) => {
        const base = value ?? market.spot ?? 0;
        const next = base * (1 + (Math.random() - 0.48) * 0.0004);
        return Math.round(next * 100) / 100;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [market]);

  if (catalog.status === "loading") return <div className="shimmer h-80 rounded-xl" />;
  if (catalog.status === "error") {
    return (
      <div className="rounded-xl border border-line px-4 py-10 text-center">
        <p>Couldn't load markets.</p>
        <button className="mt-4 h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => catalog.refetch()}>Retry</button>
      </div>
    );
  }
  if (!market) {
    return (
      <div>
        <p className="text-muted">That market is not on the board.</p>
        <Link to="/" className="mt-4 inline-block text-primary">Back to markets</Link>
      </div>
    );
  }

  if (market.layout === "updown") {
    return <UpDown market={market} now={now} spot={spot ?? market.spot ?? 0} bookOpen={bookOpen} setBookOpen={setBookOpen} />;
  }

  const take = range === "1H" ? 8 : range === "6H" ? 12 : range === "1D" ? 16 : range === "1W" ? 24 : range === "1M" ? 28 : 32;
  const source = market.resolutionSource && /^https?:\/\//i.test(market.resolutionSource) ? market.resolutionSource : "";
  const related = catalog.markets.filter((item) => item.id !== market.id && item.category === market.category).slice(0, 4);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <article className="lg:col-span-8">
        <p className="text-xs text-muted capitalize">{categoryLabel(market.category)} · {market.tag}</p>
        <div className="mt-2 flex items-start gap-3">
          <AssetIcon market={market} className="size-10" />
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{market.title}</h1>
        </div>
        <div className="mt-4 flex flex-wrap gap-1">
          {ranges.map((item) => (
            <button key={item} onClick={() => setRange(item)} className={`h-7 rounded-full px-2 text-xs font-semibold ${range === item ? "bg-fg text-bg" : "text-muted"}`}>
              {item === "ALL" ? "ALL" : item}
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <PriceChart
            series={market.outcomes.slice(0, 4).map((outcome) => ({ name: outcome.name, data: outcome.history.slice(-take) }))}
            height={300}
          />
        </div>
        <p className="mt-2 text-xs text-faint tabular-nums">{compactUsd(market.volume)} Vol · {market.closes}</p>
        <Hip4Line market={market} />
        <ul className="mt-4 divide-y divide-line">
          {market.outcomes.map((outcome) => (
            <li key={outcome.id} className="flex flex-wrap items-center gap-3 py-3">
              <button onClick={() => setOutcomeId(outcome.id)} className="min-w-0 flex-1 text-left">
                <p className="font-medium">{outcome.name}</p>
                <p className="text-xs text-faint tabular-nums">{compactUsd(market.volume / market.outcomes.length)} Vol</p>
              </button>
              <span className="w-16 text-right text-2xl font-semibold tabular-nums">{Math.round(outcome.price)}%</span>
              <button onClick={() => setOutcomeId(outcome.id)} className="btn-yes h-10 bg-yes px-3 text-sm font-semibold text-yes-fg">
                Buy Yes {cents(outcome.price)}¢
              </button>
              <button onClick={() => setOutcomeId(outcome.id)} className="btn-no h-10 bg-no px-3 text-sm font-semibold text-no-fg">
                Buy No {cents(Math.max(0.1, 100 - outcome.price))}¢
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex gap-4 border-b border-line text-sm">
          <button className={`pb-2 ${tab === "rules" ? "nav-underline font-semibold" : "text-muted"}`} onClick={() => setTab("rules")}>Rules</button>
          <button className={`pb-2 ${tab === "context" ? "nav-underline font-semibold" : "text-muted"}`} onClick={() => setTab("context")}>Market context</button>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted">{tab === "rules" ? market.blurb : "One winning share redeems 1 unit of collateral. A void pays 1 over the number of outcomes."}</p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-xs text-faint">Resolution source</p>
            {source ? <a className="mt-2 block text-sm break-all text-primary" href={source}>{source}</a> : <p className="mt-2 text-sm text-muted">Posted with the market.</p>}
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-xs text-faint">Resolver</p>
            <p className="mt-2 text-sm">{demoMode ? "Demo resolver" : "Set per market on the exchange"}</p>
          </div>
        </div>
      </article>
      <div className="lg:col-span-4">
        <div className="lg:sticky lg:top-24 space-y-4">
          <TradeTicket market={market} outcomeId={outcomeId} onOutcome={setOutcomeId} />
          <Link to="/invest" className="block rounded-xl border border-line bg-surface p-3 text-sm">
            <p className="font-semibold">Related perps</p>
            <p className="text-muted">Coming soon</p>
          </Link>
          <ul className="space-y-2 text-sm">
            {related.map((item) => (
              <li key={item.id}>
                <Link to="/market/$id" params={{ id: item.id }} className="flex justify-between gap-2 hover:text-primary">
                  <span className="line-clamp-2">{item.title}</span>
                  <span className="tabular-nums text-muted">{Math.round(item.outcomes[0]?.price ?? 0)}%</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Hip4Line({ market }: { market: Market }) {
  const quote = useSignedQuote(market.mirrored ? market.onchainId ?? null : null, market.onchainId ?? null);
  if (!market.mirrored) return null;
  const mid = quote.data ? ` · mid ${(quote.data.priceBps / 100).toFixed(1)}¢` : "";
  return <p className="mt-2 text-xs text-glow">Priced by Hyperliquid HIP-4 ±3¢{mid}</p>;
}

function UpDown({
  market,
  now,
  spot,
  bookOpen,
  setBookOpen,
}: {
  market: Market;
  now: number;
  spot: number;
  bookOpen: boolean;
  setBookOpen: (value: boolean) => void;
}) {
  const catalog = useCatalog();
  const buy = useDemoBook((s) => s.buy);
  const enter = useDemoBook((s) => s.enter);
  const entered = useDemoBook((s) => s.entered);
  const windowMs = (market.windowMin ?? 5) * 60 * 1000;
  const remain = windowMs - (now % windowMs);
  const mins = Math.floor(remain / 60000);
  const secs = Math.floor((remain % 60000) / 1000);
  const target = market.target ?? spot;
  const up = market.outcomes[0]?.price ?? 50;
  const peers = catalog.markets.filter((item) => item.layout === "updown" && item.id !== market.id);
  const path = market.outcomes[0]?.history.map((point, index) => target + (spot - target) * (index / 31) + (point - 50) * (spot * 0.0008)) ?? [];
  const slots = [0, 1, 2, 3, 4].map((step) => {
    const date = new Date(now - remain + step * windowMs);
    return date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  });

  function tap(spend: number) {
    if (!entered) enter();
    const error = buy(market.id, 0, up, spend);
    if (error) return;
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <article className="lg:col-span-8">
        <div className="flex items-start gap-3">
          <AssetIcon market={market} className="size-10" />
          <div>
            <h1 className="text-2xl font-semibold">{market.title}</h1>
            <p className="text-xs text-muted">{market.closes}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-6">
          <div>
            <p className="text-xs text-faint">Price to beat</p>
            <p className="text-xl font-semibold tabular-nums text-primary">{money(target)}</p>
          </div>
          <div>
            <p className="text-xs text-faint">Current price</p>
            <p className={`text-xl font-semibold tabular-nums ${spot >= target ? "text-up" : "text-down"}`}>{money(spot)}</p>
          </div>
          <p className="ml-auto font-semibold tabular-nums">{String(mins).padStart(2, "0")} <span className="text-xs text-faint">MIN</span> {String(secs).padStart(2, "0")} <span className="text-xs text-faint">SECS</span></p>
        </div>
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <PriceChart series={[{ name: "Price", data: path }]} mode="price" target={target} height={280} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {["↑", "↓", "↑", "↑", "↓"].map((arrow, index) => (
            <span key={index} className={`rounded-full px-2 py-0.5 text-xs ${arrow === "↑" ? "bg-yes/30 text-up" : "bg-no/30 text-down"}`}>{arrow}</span>
          ))}
          {slots.map((slot) => (
            <span key={slot} className="rounded-full bg-surface-2 px-2 py-0.5 text-xs tabular-nums">{slot}</span>
          ))}
        </div>
        <button className="mt-4 flex h-11 w-full items-center justify-between rounded-lg border border-line px-3 text-sm font-semibold" onClick={() => setBookOpen(!bookOpen)}>
          Order book
          <span className="text-xs font-normal text-faint">$0 Vol.</span>
        </button>
        {bookOpen ? (
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs tabular-nums text-muted">
            <p>Up {cents(up)}¢ · {compactUsd(market.volume * (up / 100))}</p>
            <p>Down {cents(100 - up)}¢ · {compactUsd(market.volume * ((100 - up) / 100))}</p>
          </div>
        ) : null}
        <p className="mt-4 text-sm text-muted">{market.blurb}</p>
      </article>
      <aside className="space-y-3 lg:col-span-4 lg:sticky lg:top-24">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center gap-2">
            <AssetIcon market={market} className="size-8" />
            <div>
              <p className="text-sm font-semibold">{market.title}</p>
              <p className="text-xs text-up">Up</p>
            </div>
          </div>
          <div className="mt-3 flex gap-3 text-sm">
            <span className="font-semibold">Buy</span>
            <span className="text-muted">Sell</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button className="btn-yes h-11 bg-yes text-sm font-semibold text-yes-fg">Up {cents(up)}¢</button>
            <button className="btn-no h-11 bg-surface-2 text-sm font-semibold text-muted">Down {cents(100 - up)}¢</button>
          </div>
          <button
            onClick={() => tap(10)}
            className="mt-3 h-11 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink"
          >
            {entered ? "Trade" : "Continue in demo"}
          </button>
          <p className="mt-4 text-sm font-semibold">One-tap buy</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {[5, 25, 100].map((amount) => (
              <button key={amount} onClick={() => tap(amount)} className="btn-chip h-16 bg-surface-2">
                <span className="block text-sm font-semibold">${amount}</span>
                <span className="text-[11px] text-up">win ${Math.round(amount / (up / 100)).toLocaleString("en-US")}</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-center text-[11px] text-faint">By trading, you accept the market rules.</p>
        </div>
        <ul className="space-y-1">
          {peers.map((item) => (
            <li key={item.id}>
              <Link to="/market/$id" params={{ id: item.id }} className="flex items-center justify-between rounded-lg px-1 py-1.5 text-sm hover:bg-surface">
                <span className="inline-flex items-center gap-2">
                  <AssetIcon market={item} className="size-5" />
                  {item.title.replace(" Up or Down · 5m", "")}
                </span>
                <span className="tabular-nums text-down">{Math.round(100 - (item.outcomes[0]?.price ?? 50))}% </span>
              </Link>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

function cents(price: number) {
  return price < 10 ? price.toFixed(1) : String(Math.round(price));
}

function money(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 100 ? 2 : 2 });
}
