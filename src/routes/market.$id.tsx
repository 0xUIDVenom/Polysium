import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TradeTicket } from "@/components/trade";
import { PriceChart } from "@/components/price-chart";
import { AssetIcon } from "@/components/asset-icon";
import { categoryLabel, compactUsd, type Market } from "@/lib/markets";
import { useCatalog } from "@/lib/catalog";
import { readPriceHistory } from "@/lib/onchain";
import { sideQuotes } from "@/lib/outcome-side";
import { MarketSocial } from "@/components/social/market-panel";
import { Hip4Badge, hip4Cents, useHip4Mark } from "@/components/hip4-mirror";
import { LastTrades } from "@/components/last-trades";

const ranges = ["1H", "6H", "1D", "1W", "1M", "ALL"] as const;

function chartSeries(market: Market, history: Map<number, number[]> | undefined, take: number) {
  return market.outcomes.slice(0, 4).map((outcome, index) => {
    const logged = history?.get(index) ?? [];
    const data = logged.length ? [...logged, outcome.price] : outcome.history;
    return { name: outcome.name, data: data.slice(-take) };
  });
}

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
  const priceHistory = useQuery({
    queryKey: ["polysium-price-history", market?.onchainId],
    enabled: market?.onchainId != null,
    queryFn: () => readPriceHistory(market!.onchainId!),
    staleTime: 30_000,
  });
  const [outcomeId, setOutcomeId] = useState("");
  const [range, setRange] = useState<(typeof ranges)[number]>("ALL");
  const [tab, setTab] = useState<"rules" | "context">("rules");
  const [bookOpen, setBookOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [spot, setSpot] = useState<number | null>(null);
  const hip4 = useHip4Mark(market?.hip4?.hlOutcome);
  const hlCents = hip4Cents(market, hip4.data);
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
      setSpot((value) => value ?? market.spot ?? null);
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
        <h1 className="text-2xl font-semibold">Launching soon</h1>
        <p className="mt-2 text-sm text-muted">That market is not on the board yet.</p>
        <section className="mx-auto mt-6 max-w-xl rounded-xl border border-line bg-surface p-4 text-left">
          <h2 className="text-sm font-semibold">Comments</h2>
          <p className="mt-2 text-sm text-muted">No comments. A wallet signature is required, and nothing is stored until a database is configured.</p>
          <textarea disabled placeholder="Comment with your wallet" className="mt-3 h-20 w-full rounded-xl border border-line bg-bg p-3 text-sm" />
          <button disabled className="mt-2 min-h-11 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-ink opacity-60">Post</button>
        </section>
        <Link to="/" className="mt-4 inline-flex min-h-11 items-center text-primary">Back to markets</Link>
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
        <p className="text-xs text-muted">{market.tag === "KNTQ" ? "KNTQ · Elysium" : `${categoryLabel(market.category)} · ${market.tag}`}</p>
        <div className="mt-2 flex items-start gap-3">
          <AssetIcon market={market} className="size-10" />
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{market.title}</h1>
        </div>
        <Hip4Badge market={market} />
        <div className="mt-4 flex flex-wrap gap-1">
          {ranges.map((item) => (
            <button key={item} onClick={() => setRange(item)} className={`h-7 rounded-full px-2 text-xs font-semibold ${range === item ? "bg-fg text-bg" : "text-muted"}`}>
              {item === "ALL" ? "ALL" : item}
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <PriceChart
            series={chartSeries(market, priceHistory.data, take)}
            height={300}
          />
        </div>
        <p className="mt-2 text-xs text-faint tabular-nums">{compactUsd(market.volume)} Vol · {market.closes}</p>
        {market.onchainId != null ? <LastTrades marketId={market.onchainId} /> : null}
        <MarketSocial market={market} />
        <ul className="mt-4 divide-y divide-line">
          {market.outcomes.map((outcome) => (
            <li key={outcome.id} className="flex flex-wrap items-center gap-3 py-3">
              <button onClick={() => setOutcomeId(outcome.id)} className="min-w-0 flex-1 text-left">
                <p className="font-medium">{outcome.name}</p>
                <p className="text-xs text-faint tabular-nums">{compactUsd(market.volume / market.outcomes.length)} Vol</p>
              </button>
              <span className="w-16 text-right text-2xl font-semibold tabular-nums">{Math.round(outcome.price)}%</span>
              {outcome.name === "Yes" && hlCents != null ? <span className="text-sm text-muted tabular-nums">HL {hlCents}¢</span> : null}
              <OutcomeButtons market={market} outcome={outcome} onPick={setOutcomeId} />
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
            <p className="mt-2 text-sm">Set per market on the exchange.</p>
          </div>
        </div>
      </article>
      <div className="lg:col-span-4">
        <div className="space-y-4 lg:sticky lg:top-24">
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
        {market.onchainId != null ? <LastTrades marketId={market.onchainId} /> : null}
        <MarketSocial market={market} />
      </article>
      <aside className="space-y-3 lg:col-span-4 lg:sticky lg:top-24">
        <TradeTicket market={market} />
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

function OutcomeButtons({
  market,
  outcome,
  onPick,
}: {
  market: Market;
  outcome: Market["outcomes"][number];
  onPick: (id: string) => void;
}) {
  const quotes = sideQuotes(market.outcomes, outcome);
  return (
    <>
      <button onClick={() => onPick(quotes.yes.id)} className="btn-yes h-10 bg-yes px-3 text-sm font-semibold text-yes-fg">
        Buy Yes {cents(quotes.yes.price)}¢
      </button>
      <button onClick={() => onPick(quotes.no.id)} className="btn-no h-10 bg-no px-3 text-sm font-semibold text-no-fg">
        Buy No {cents(quotes.no.price)}¢
      </button>
    </>
  );
}

function cents(price: number) {
  return price < 10 ? price.toFixed(1) : String(Math.round(price));
}

function money(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 100 ? 2 : 2 });
}
