import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { Spark } from "@/components/spark";
import { Crest } from "@/components/icons";
import { markets } from "@/lib/markets";
import { useBook } from "@/lib/book";

export const Route = createFileRoute("/invest")({ component: PerpsPage });

function PerpsPage() {
  const quotes = useBook((s) => s.quotes);
  const perps = markets.filter((m) => m.kind === "perp" && m.perp);
  const ranked = perps
    .map((m) => {
      const px = quotes[`perp:${m.id}`] ?? m.perp!.price;
      const change = ((px - m.perp!.history[0]) / m.perp!.history[0]) * 100;
      return { m, px, change };
    })
    .sort((a, b) => b.change - a.change);

  return (
    <Shell>
      <h1 className="text-4xl font-semibold">Perps</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Tradez actions, crypto, indices et matières premières 24h/24 avec un levier affiché jusqu'à 50×. Cash papier uniquement.
      </p>
      <h2 className="mt-8 text-sm font-semibold">À la une</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {ranked.map(({ m, px, change }) => (
          <Link key={m.id} to="/market/$id" params={{ id: m.id }} className="rounded-2xl border border-line bg-surface p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">{m.perp!.symbol}</span>
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-faint">10×</span>
            </div>
            <p className="text-xs text-faint">{m.title}</p>
            <Spark data={[...m.perp!.history.slice(0, -1), px]} tone={change >= 0 ? "up" : "down"} height={64} />
            <p className="mt-1 text-sm font-semibold tabular-nums">
              ${px >= 1000 ? px.toFixed(0) : px.toFixed(2)}{" "}
              <span className={change >= 0 ? "text-up" : "text-down"}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(2)}%
              </span>
            </p>
          </Link>
        ))}
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <Board title="Plus fortes hausses" rows={ranked.filter((r) => r.change >= 0)} />
        <Board title="Plus fortes baisses" rows={[...ranked].reverse().filter((r) => r.change < 0)} />
      </div>
    </Shell>
  );
}

function Board({
  title,
  rows,
}: {
  title: string;
  rows: { m: (typeof markets)[number]; px: number; change: number }[];
}) {
  return (
    <section>
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-3 divide-y divide-line">
        {rows.length === 0 ? <li className="py-4 text-sm text-faint">Rien dans ce sens pour l'instant.</li> : null}
        {rows.map(({ m, px, change }) => (
          <li key={m.id}>
            <Link to="/market/$id" params={{ id: m.id }} className="flex items-center gap-3 py-3">
              <Crest id={m.id} name={m.perp!.symbol} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{m.perp!.symbol}</span>
                <span className="block text-xs text-faint">{m.title}</span>
              </span>
              <span className="text-sm font-semibold tabular-nums">${px >= 1000 ? px.toFixed(0) : px.toFixed(2)}</span>
              <span className={`w-24 text-right text-sm font-semibold tabular-nums ${change >= 0 ? "text-up" : "text-down"}`}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(2)}%
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
