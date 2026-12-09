import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { DenseCard } from "@/components/board";
import { categoryLabel } from "@/lib/markets";
import { useCatalog } from "@/lib/catalog";
import { isHypeMarket, isKntqMarket, tierForSlug } from "@/config/tiers";
import { formatQuote, useTierStats } from "@/lib/tier-stats";
import { tierGate } from "@/components/tier-bar";

export const Route = createFileRoute("/c/$slug")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.slug === "hype" ? "HYPE" : categoryLabel(params.slug)} · Polysium` },
      { name: "description", content: "Polysium markets in this category." },
    ],
  }),
  component: CategoryPage,
});

function CategoryPage() {
  const { slug } = Route.useParams();
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) throw notFound();
  return (
    <Shell>
      <CategoryBody slug={slug} />
    </Shell>
  );
}

function CategoryBody({ slug }: { slug: string }) {
  const catalog = useCatalog();
  const stats = useTierStats();
  const tier = tierForSlug(slug);
  const title = slug === "hype" ? "HYPE" : categoryLabel(slug);
  const list = catalog.markets.filter((market) => {
    if (slug === "hype") return isHypeMarket(market);
    if (isHypeMarket(market)) return false;
    return market.category === slug;
  });

  if (slug === "elysium") {
    const elysiumMarkets = catalog.markets.filter((market) => isKntqMarket(market));
    return (
      <div>
        <h1 className="text-3xl font-semibold">KNTQ · Elysium</h1>
        <p className="mt-2 max-w-xl text-sm text-muted">KNTQ markets show here after the owner creates them on the exchange.</p>
        {catalog.status === "loading" ? <div className="mt-6 h-40 animate-pulse rounded-xl bg-surface" /> : null}
        {catalog.status === "error" ? (
          <div className="mt-8 text-center">
            <p className="text-sm text-muted">Couldn't load markets.</p>
            <button className="mt-4 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => catalog.refetch()}>Retry</button>
          </div>
        ) : null}
        {catalog.status !== "error" && elysiumMarkets.length === 0 ? <p className="mt-8 text-sm text-muted">No KNTQ markets on the exchange yet.</p> : null}
        {elysiumMarkets.length > 0 ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {elysiumMarkets.map((market) => <DenseCard key={market.id} market={market} />)}
          </div>
        ) : null}
      </div>
    );
  }

  if (!tier) {
    return (
      <div>
        <h1 className="text-3xl font-semibold">{title}</h1>
        <p className="mt-3 max-w-xl text-sm text-muted">Coming later. This category is not in the current tiers.</p>
        <Link to="/c/$slug" params={{ slug: "hype" }} className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink">Trade HYPE markets</Link>
      </div>
    );
  }

  if (!tier.live) {
    const gate = tierGate(stats.data, tier);
    return (
      <div>
        <h1 className="text-3xl font-semibold">{title} unlocks at Tier {tier.id}</h1>
        <p className="mt-3 max-w-xl text-sm text-muted">Both targets have to be met. The owner then confirms the tier and creates the markets. This page does not open them.</p>
        {stats.isPending ? <div className="mt-4 h-8 max-w-md animate-pulse rounded-lg bg-surface" /> : null}
        {stats.data?.status === "ready" ? (
          <div className="mt-4 max-w-md text-sm">
            <p>TVL {formatQuote(stats.data.tvl, stats.data.decimals)} of {formatQuote(tier.tvl, stats.data.decimals)}</p>
            <p className="mt-1">Volume {formatQuote(stats.data.volume, stats.data.decimals)} of {formatQuote(tier.volume, stats.data.decimals)}</p>
            <div className="mt-3 h-1 overflow-hidden rounded-full" style={{ background: "#1B1F2B" }}>
              <div className="h-full" style={{ width: `${gate?.pct ?? 0}%`, background: "#8B9CFF" }} />
            </div>
          </div>
        ) : null}
        {stats.data && stats.data.status !== "ready" && !stats.isPending ? (
          <p className="mt-4 text-sm text-muted">Tier data unavailable. <button className="min-h-11 px-2 font-semibold text-glow" onClick={() => void stats.refetch()}>Retry</button></p>
        ) : null}
        <Link to="/c/$slug" params={{ slug: "hype" }} className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink">Trade HYPE markets</Link>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted">{slug === "hype" ? "HYPE markets show here after the owner creates them on the exchange." : "Prices are probabilities."}</p>
      {catalog.status === "loading" ? <div className="mt-6 h-40 animate-pulse rounded-xl bg-surface" /> : null}
      {catalog.status === "error" ? (
        <div className="mt-8 text-center">
          <p className="text-sm text-muted">Couldn't load markets.</p>
          <button className="mt-4 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => catalog.refetch()}>Retry</button>
        </div>
      ) : null}
      {list.length === 0 ? <p className="mt-8 text-sm text-muted">No {title} markets on the exchange yet.</p> : (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {list.map((market) => <DenseCard key={market.id} market={market} />)}
        </div>
      )}
    </div>
  );
}
