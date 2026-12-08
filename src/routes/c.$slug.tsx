import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { MarketCard } from "@/components/bits";
import { byCategory, categoryLabel, CATEGORIES } from "@/lib/markets";

export const Route = createFileRoute("/c/$slug")({ component: CategoryPage });

function CategoryPage() {
  const { slug } = Route.useParams();
  const known = CATEGORIES.some((c) => c.slug === slug);
  const list = known ? byCategory(slug) : [];
  return (
    <Shell>
      <h1 className="text-3xl font-semibold">{known ? categoryLabel(slug) : "Inconnu"}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted">
        Chaque prix est une chance implicite. Ouvrez une carte pour acheter Oui ou Non avec le cash démo.
      </p>
      {list.length === 0 ? (
        <p className="mt-8 text-muted">Rien ici pour l'instant.</p>
      ) : (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {list.map((m) => (
            <MarketCard key={m.id} market={m} />
          ))}
        </div>
      )}
      <Link to="/" className="mt-8 inline-block text-sm font-semibold text-primary">
        Tous les marchés
      </Link>
    </Shell>
  );
}
