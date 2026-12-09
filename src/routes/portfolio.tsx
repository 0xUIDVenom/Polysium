import { createFileRoute, Link } from "@tanstack/react-router";
import { formatUnits } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { erc20Abi } from "viem";
import { Shell } from "@/components/shell";
import { useCatalog } from "@/lib/catalog";
import { COLLATERAL_SYMBOL, quoteAddress } from "@/lib/chains";
import { money } from "@/lib/markets";
import { canRedeemPosition } from "@/lib/outcome-side";
import { RedeemButton } from "@/components/chain-ticket";

export const Route = createFileRoute("/portfolio")({
  head: () => ({
    meta: [
      { title: "Portfolio · Polysium" },
      { name: "description", content: "Your Polysium positions on Elysium." },
    ],
  }),
  component: PortfolioPage,
});

function PortfolioPage() {
  return (
    <Shell>
      <Book />
    </Shell>
  );
}

function Book() {
  const catalog = useCatalog();
  const { address, isConnected } = useAccount();
  const balance = useReadContract({
    address: quoteAddress || undefined,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && quoteAddress) },
  });

  const rows = catalog.markets.flatMap((m) =>
    m.outcomes
      .filter((o) => (o.shares ?? 0n) > 0n)
      .map((o) => ({ market: m, outcome: o })),
  );
  const available = balance.data != null ? Number(formatUnits(balance.data, 6)) : null;
  const signedIn = isConnected;

  return (
    <div>
      <h1 className="text-3xl font-semibold">Portfolio</h1>
      <p className="mt-1 text-sm text-muted">Your positions.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Stat k="Available" v={available == null ? "—" : money(available, 2)} />
        <Stat k="Open positions" v={signedIn ? String(rows.length) : "—"} />
        <Stat k="Collateral" v={COLLATERAL_SYMBOL} />
      </div>
      {!signedIn ? (
        <div className="mt-8 rounded-xl border border-line px-4 py-12 text-center">
          <p className="text-lg font-semibold">Connect wallet</p>
          <p className="mt-2 text-sm text-muted">Positions show up after you connect the wallet that holds them.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-8 rounded-xl border border-line px-4 py-12 text-center">
          <p className="text-lg font-semibold">No positions yet</p>
          <Link to="/" className="mt-4 inline-flex h-11 items-center rounded-lg border border-line px-5 text-sm font-semibold">
            Browse markets
          </Link>
        </div>
      ) : (
        <ul className="mt-8 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {rows.map(({ market, outcome }) => {
            const shares = Number(formatUnits(outcome.shares ?? 0n, 6));
            const index = market.outcomes.findIndex((item) => item.id === outcome.id);
            const won = Boolean(market.settled && index === market.winner);
            const lost = Boolean(market.settled && index !== market.winner);
            const value = market.voided
              ? shares / market.outcomes.length
              : market.settled
                ? won
                  ? shares
                  : 0
                : shares * (outcome.price / 100);
            return (
              <li key={outcome.id} className="flex flex-wrap items-center gap-3 bg-surface px-4 py-4">
                <div className="min-w-48 flex-1">
                  <Link to="/market/$id" params={{ id: market.id }} className="font-medium">
                    {market.title}
                  </Link>
                  <p className="text-sm text-muted">
                    {outcome.name} · {shares.toFixed(2)} shares
                  </p>
                </div>
                <p className="font-semibold tabular-nums">{money(value, 2)}</p>
                {won ? <span className="rounded-md bg-yes px-2 py-1 text-xs font-semibold text-yes-fg">Won</span> : null}
                {lost ? <span className="rounded-md bg-no px-2 py-1 text-xs font-semibold text-no-fg">Lost</span> : null}
                {market.voided ? <span className="rounded-md bg-surface-2 px-2 py-1 text-xs font-semibold">Void</span> : null}
                {market.onchainId != null && canRedeemPosition({
                  settled: market.settled,
                  voided: market.voided,
                  winner: market.winner,
                  outcomeIndex: index,
                  shares: outcome.shares ?? 0n,
                }) ? <RedeemButton marketId={market.onchainId} outcome={outcome.name} shares={outcome.shares ?? 0n} /> : null}
                {!market.settled && !market.voided ? (
                  <p className="text-xs text-faint tabular-nums">Mark {Math.round(outcome.price)}¢</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs font-semibold tracking-wide text-faint uppercase">{k}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{v}</p>
    </div>
  );
}
