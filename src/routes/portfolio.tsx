import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Shell } from "@/components/shell";
import { getMarket, money } from "@/lib/markets";
import { markValue, useBook } from "@/lib/book";

export const Route = createFileRoute("/portfolio")({ component: PortfolioPage });

function PortfolioPage() {
  const signedIn = useBook((s) => s.signedIn);
  const name = useBook((s) => s.name);
  const cash = useBook((s) => s.cash);
  const positions = useBook((s) => s.positions);
  const fills = useBook((s) => s.fills);
  useBook((s) => s.quotes);
  const openAuth = useBook((s) => s.openAuth);
  const closePosition = useBook((s) => s.closePosition);
  const invested = positions.reduce((sum, p) => sum + markValue(p), 0);
  const value = cash + invested;
  const pnl = value - 10000;

  return (
    <Shell>
      <p className="text-sm text-muted">Portfolio</p>
      <h1 className="mt-1 text-3xl font-semibold">{signedIn ? name : "Paper book"}</h1>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Stat k="Equity" v={money(value, 2)} />
        <Stat k="Cash" v={money(cash, 2)} />
        <Stat k="Open P&L vs start" v={`${pnl >= 0 ? "+" : ""}${money(pnl, 2)}`} tone={pnl >= 0 ? "up" : "down"} />
      </div>
      {!signedIn ? (
        <button onClick={() => openAuth(true)} className="mt-6 h-12 rounded-full bg-primary px-6 font-semibold text-primary-ink">
          Sign up to trade
        </button>
      ) : null}
      <h2 className="mt-10 text-xl font-semibold">Positions</h2>
      {positions.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          No open contracts.{" "}
          <Link to="/" className="text-primary">
            Browse markets
          </Link>
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-3xl border border-line">
          {positions.map((p) => {
            const m = getMarket(p.marketId);
            const mv = markValue(p);
            const diff = mv - p.cost;
            const label =
              p.outcomeId === "perp"
                ? `${m?.perp?.symbol ?? "Perp"} ${p.side}`
                : `${m?.outcomes.find((o) => o.id === p.outcomeId)?.name ?? "Contract"} ${p.side}`;
            return (
              <li key={p.key} className="flex flex-wrap items-center gap-3 bg-surface px-4 py-4">
                <div className="min-w-48 flex-1">
                  <Link to="/market/$id" params={{ id: p.marketId }} className="font-medium hover:text-primary">
                    {m?.title ?? p.marketId}
                  </Link>
                  <p className="text-sm text-muted">
                    {label} · {p.qty.toFixed(2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums">{money(mv, 2)}</p>
                  <p className={`text-sm tabular-nums ${diff >= 0 ? "text-up" : "text-down"}`}>
                    {diff >= 0 ? "+" : ""}
                    {money(diff, 2)}
                  </p>
                </div>
                <button
                  className="h-10 rounded-full border border-line px-4 text-sm font-semibold"
                  onClick={() => {
                    const err = closePosition(p.key);
                    if (err) toast.error(err);
                    else toast.success("Position closed");
                  }}
                >
                  Close
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <h2 className="mt-10 text-xl font-semibold">Fills</h2>
      {fills.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Fills show up here after you trade.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {fills.map((f) => (
            <li key={f.id} className="flex items-center justify-between rounded-2xl border border-line px-4 py-3 text-sm">
              <span>
                <span className="font-semibold uppercase">{f.side}</span> {f.label}
              </span>
              <span className="text-muted tabular-nums">{money(Math.abs(f.cost), 2)}</span>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-3xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold tracking-wide text-faint uppercase">{k}</p>
      <p className={`mt-2 text-2xl font-semibold tabular-nums ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""}`}>
        {v}
      </p>
    </div>
  );
}
