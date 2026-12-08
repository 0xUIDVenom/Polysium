import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { TradeTicket } from "@/components/trade";
import { RedeemButton } from "@/components/chain-ticket";
import { categoryLabel, compactUsd } from "@/lib/markets";
import { Spark } from "@/components/spark";
import { useCatalog } from "@/lib/catalog";

export const Route = createFileRoute("/market/$id")({
  head: () => ({
    meta: [
      { title: "Market · Polysium" },
      { name: "description", content: "The prediction market for Elysium." },
    ],
  }),
  component: MarketPage,
});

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
  const [outcomeId, setOutcomeId] = useState("");
  useEffect(() => {
    if (market) {
      document.title = `${market.title} · Polysium`;
      setOutcomeId((current) => current || market.outcomes[0]?.id || "");
    }
  }, [market]);

  if (catalog.status === "loading") {
    return <div className="h-80 animate-pulse rounded-xl bg-surface" />;
  }
  if (catalog.status === "error") {
    return (
      <div className="rounded-xl border border-line px-4 py-10 text-center">
        <p className="text-lg font-semibold">Couldn't load markets.</p>
        <button className="mt-4 h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => catalog.refetch()}>
          Retry
        </button>
      </div>
    );
  }
  if (!market || market.outcomes.length !== 2) {
    return (
      <div>
        <p className="text-muted">That contract is not on the board.</p>
        <Link to="/" className="mt-4 inline-block text-primary">
          Back to markets
        </Link>
      </div>
    );
  }

  const closed = Boolean(market.settled || market.voided);
  const source = market.resolutionSource && /^https?:\/\//i.test(market.resolutionSource) ? market.resolutionSource : "";
  const related = catalog.markets.filter((m) => m.category === market.category && m.id !== market.id).slice(0, 4);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <article className="lg:col-span-8">
        <p className="text-sm text-muted">
          <Link to="/c/$slug" params={{ slug: market.category }} className="hover:text-fg">
            {categoryLabel(market.category)}
          </Link>
          <span> · {market.tag}</span>
          {market.live ? <span className="ml-2 text-down">Live</span> : null}
          {market.voided ? <span className="ml-2">Voided</span> : null}
          {market.settled ? <span className="ml-2">Settled</span> : null}
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{market.title}</h1>
        {(() => {
          const selected = market.outcomes.find((item) => item.id === outcomeId) ?? market.outcomes[0];
          return selected && selected.history.length > 8 ? (
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-surface">
              <Spark data={selected.history} tone="up" height={220} />
            </div>
          ) : null;
        })()}
        <ul className="mt-6 space-y-3">
          {market.outcomes.map((o, index) => {
            const won = market.settled && index === market.winner;
            const lost = market.settled && index !== market.winner;
            return (
              <li key={o.id}>
                <button
                  onClick={() => setOutcomeId(o.id)}
                  className={`w-full rounded-xl border px-3 py-3 text-left ${outcomeId === o.id ? "border-primary" : "border-line"}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{o.name}</span>
                    <span className="tabular-nums">{Math.round(o.price)}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, o.price))}%` }} />
                  </div>
                  {won ? <p className="mt-2 text-xs font-semibold text-up">Won</p> : null}
                  {lost ? <p className="mt-2 text-xs font-semibold text-down">Lost</p> : null}
                  {market.voided ? <p className="mt-2 text-xs text-muted">Void · pays 1/{market.outcomes.length} per share</p> : null}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-sm text-faint">
          {compactUsd(market.volume)} vol. · {market.closes}
        </p>
        {closed && market.onchainId != null ? (
          <div className="mt-4">
            <RedeemButton marketId={market.onchainId} />
          </div>
        ) : null}
        <section className="mt-8">
          <h2 className="text-sm font-semibold">Rules</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{market.blurb}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            One winning share redeems 1 unit of collateral. A void pays 1/{market.outcomes.length} per share. The launch fee is 0.
          </p>
          <h2 className="mt-6 text-sm font-semibold">Resolution source</h2>
          {source ? (
            <a className="mt-2 block text-sm break-all text-primary" href={source} target="_blank" rel="noreferrer">
              {source}
            </a>
          ) : (
            <p className="mt-2 text-sm text-muted">The resolver posts the source with the market.</p>
          )}
        </section>
        {related.length > 0 ? (
          <section className="mt-8">
            <h2 className="text-sm font-semibold">Related</h2>
            <ul className="mt-2 space-y-2">
              {related.map((m) => (
                <li key={m.id}>
                  <Link to="/market/$id" params={{ id: m.id }} className="text-sm hover:text-primary">
                    {m.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </article>
      <div className="lg:col-span-4">
        <TradeTicket market={market} outcomeId={outcomeId} onOutcome={setOutcomeId} />
      </div>
    </div>
  );
}
