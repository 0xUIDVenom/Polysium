import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { exchangeAddress } from "@/lib/chains";
import { useCatalog } from "@/lib/catalog";
import { txUrl } from "@/lib/tx";
import { formatTradeRow, mergeOwnTrade, timeAgo, type TradeRow } from "@/lib/trade-format";
import { loadRecentTrades, ownTrades, subscribeOwnTrade, type OwnTrade } from "@/lib/recent-trades";

function rowFromOwn(trade: OwnTrade): TradeRow {
  return {
    id: `${trade.tx}-own`,
    wallet: trade.wallet,
    action: trade.action,
    outcome: trade.outcome,
    amount: trade.amount,
    cents: trade.cents,
    time: "just now",
    tx: trade.tx,
    url: trade.url,
    marketId: trade.marketId,
  };
}

function TimeAgo({ unix }: { unix: number }) {
  const [label, setLabel] = useState("—");
  useEffect(() => {
    const tick = () => {
      const now = Math.floor(Date.now() / 1000);
      setLabel(timeAgo(unix > 0 ? unix : now, now));
    };
    tick();
    const id = window.setInterval(tick, 10_000);
    return () => window.clearInterval(id);
  }, [unix]);
  return <span className="tabular-nums text-faint">{label}</span>;
}

export function LastTrades({
  marketId,
  variant = "list",
}: {
  marketId?: number;
  variant?: "list" | "strip";
}) {
  const catalog = useCatalog();
  const queryClient = useQueryClient();
  const [own, setOwn] = useState<OwnTrade[]>(() => ownTrades());
  const query = useQuery({
    queryKey: ["last-trades", exchangeAddress],
    enabled: Boolean(exchangeAddress),
    queryFn: () => loadRecentTrades(),
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

  useEffect(() => {
    return subscribeOwnTrade((trade) => {
      setOwn(ownTrades());
      if (marketId == null || trade.marketId === String(marketId)) {
        void queryClient.invalidateQueries({ queryKey: ["last-trades"] });
      }
    });
  }, [marketId, queryClient]);

  const namesFor = (id: string) => catalog.markets.find((market) => String(market.onchainId ?? "") === id)?.outcomes.map((outcome) => outcome.name);
  const titleFor = (id: string) => catalog.markets.find((market) => String(market.onchainId ?? "") === id)?.title ?? "";
  const explorer = txUrl("").replace(/\/tx\/$/, "");
  const chainRows: TradeRow[] = (query.data ?? [])
    .filter((trade) => marketId == null || trade.marketId === String(marketId))
    .map((trade) =>
      formatTradeRow({
        marketId: trade.marketId,
        trader: trade.trader,
        buy: trade.buy,
        outcome: trade.outcome,
        outcomeNames: namesFor(trade.marketId),
        collateral: BigInt(trade.collateral),
        priceWad: BigInt(trade.priceWad),
        timestamp: trade.timestamp,
        now: 0,
        tx: trade.tx,
        index: trade.index,
        explorer,
      }),
    );
  const ownRows = own
    .filter((trade) => marketId == null || trade.marketId === String(marketId))
    .map((trade) => rowFromOwn(trade));
  const limit = variant === "strip" ? 5 : 12;
  const rows = ownRows.reduce((list, trade) => mergeOwnTrade(list, trade), chainRows).slice(0, limit);

  return (
    <section aria-label="Last trades" className={variant === "strip" ? "mb-4 rounded-xl border border-line bg-surface" : "mt-4 rounded-xl border border-line bg-surface"}>
      <div className="flex items-center justify-between px-3 py-2">
        <h2 className="text-sm font-semibold">Last trades</h2>
        {query.isFetching ? <span className="text-[10px] font-semibold tracking-wide text-faint uppercase">Live</span> : null}
      </div>
      {query.isError ? <p className="px-3 pb-3 text-sm text-muted">Trades are unavailable.</p> : null}
      {!query.isError && query.isSuccess && rows.length === 0 ? <p className="px-3 pb-3 text-sm text-muted">No trades yet</p> : null}
      {!query.isError && query.isPending ? <p className="px-3 pb-3 text-sm text-muted">Loading trades…</p> : null}
      {rows.length > 0 ? (
        <ul className="divide-y divide-line">
          {rows.slice(0, limit).map((row) => {
            const highlight = own.some((trade) => trade.tx.toLowerCase() === row.tx.toLowerCase());
            return (
              <li key={row.id} className={highlight ? "trade-live" : undefined}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm">
                  <span className="font-semibold tabular-nums">{row.wallet}</span>
                  <span className={row.action === "Bought" ? "text-up" : "text-down"}>{row.action}</span>
                  <span>{row.outcome}</span>
                  <span className="tabular-nums">{row.amount}</span>
                  <span className="tabular-nums text-muted">{row.cents}</span>
                  <TimeAgo unix={(query.data ?? []).find((trade) => trade.tx.toLowerCase() === row.tx.toLowerCase())?.timestamp ?? 0} />
                  <a href={row.url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex min-h-11 items-center text-xs font-semibold text-glow">
                    Tx
                  </a>
                  {variant === "strip" && titleFor(row.marketId) ? <span className="w-full truncate text-xs text-faint">{titleFor(row.marketId)}</span> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
