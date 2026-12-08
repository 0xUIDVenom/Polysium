import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { MarketCard } from "@/components/bits";
import { categoryLabel, CATEGORIES } from "@/lib/markets";
import { useCatalog } from "@/lib/catalog";

export const Route = createFileRoute("/c/$slug")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.slug} · Polysium` },
      { name: "description", content: "Polysium markets in this category." },
    ],
  }),
  component: CategoryPage,
});

function CategoryPage() {
  const { slug } = Route.useParams();
  const known = CATEGORIES.some((c) => c.slug === slug);
  if (!known) throw notFound();
  return (
    <Shell>
      <CategoryBody slug={slug} />
    </Shell>
  );
}

function CategoryBody({ slug }: { slug: string }) {
  const catalog = useCatalog();
  const list = catalog.markets.filter((m) => m.kind !== "perp" && m.category === slug);
  return (
    <div>
      <h1 className="text-3xl font-semibold">{categoryLabel(slug)}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted">Prices are probabilities.</p>
      {catalog.status === "loading" ? <div className="mt-6 h-40 animate-pulse rounded-xl bg-surface" /> : null}
      {list.length === 0 && catalog.status !== "loading" ? (
        <p className="mt-8 text-sm text-muted">No markets in this category yet.</p>
      ) : (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {list.map((m) => (
            <MarketCard key={m.id} market={m} />
          ))}
        </div>
      )}
      <Link to="/" className="mt-8 inline-flex h-11 items-center rounded-lg border border-line px-5 text-sm font-semibold">
        All markets
      </Link>
    </div>
  );
}
