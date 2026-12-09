import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Shell } from "@/components/shell";
import { socialGet, shortAddress } from "@/lib/social/live";

type Caller = {
  address: string;
  calls: number;
  accuracy: number | null;
  avgReturn: number | null;
  pnlLabel: string | null;
  explorer: string;
};

type Trader = {
  address: string;
  pnl: number;
  pnlLabel: string;
  winRate: number | null;
  explorer: string;
};

export const Route = createFileRoute("/leaderboard")({
  head: () => ({ meta: [{ title: "Leaderboard · Polysium" }] }),
  component: BoardPage,
});

function formatReturn(value: number) {
  const pct = Math.round(value * 1000) / 10;
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function BoardPage() {
  const [tab, setTab] = useState<"traders" | "callers">("callers");
  const board = useQuery({
    queryKey: ["social-leaderboard"],
    queryFn: () =>
      socialGet<{ notice: string | null; callers: Caller[]; traders: Trader[] }>(
        "/api/social/leaderboard",
      ),
    retry: false,
  });
  const callers = board.data?.callers ?? [];
  const traders = board.data?.traders ?? [];
  return (
    <Shell>
      <h1 className="text-2xl font-semibold">Leaderboard</h1>
      <p className="mt-1 text-sm text-muted">
        Callers ranked by accuracy since their snapshotted price, then by return.
      </p>
      <div className="mt-3 flex gap-3 text-sm">
        <button
          className={`min-h-11 ${tab === "callers" ? "font-semibold" : "text-muted"}`}
          onClick={() => setTab("callers")}
        >
          Callers
        </button>
        <button
          className={`min-h-11 ${tab === "traders" ? "font-semibold" : "text-muted"}`}
          onClick={() => setTab("traders")}
        >
          Traders
        </button>
      </div>
      {tab === "callers" && board.data?.notice ? (
        <p className="mt-4 text-sm text-muted">Comments coming soon</p>
      ) : null}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-faint">
            <tr>
              <th>#</th>
              <th>Wallet</th>
              <th className="text-right">{tab === "traders" ? "PnL" : "Accuracy"}</th>
              <th className="text-right">{tab === "traders" ? "Win" : "Avg"}</th>
            </tr>
          </thead>
          <tbody>
            {tab === "callers"
              ? callers.slice(0, 25).map((row, index) => (
                  <tr key={row.address} className="border-t border-line">
                    <td className="py-2 tabular-nums">{index + 1}</td>
                    <td>
                      <a
                        href={row.explorer}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-primary"
                      >
                        {shortAddress(row.address)}
                      </a>
                    </td>
                    <td className="text-right tabular-nums">
                      {row.accuracy == null ? "—" : `${Math.round(row.accuracy * 100)}%`}
                    </td>
                    <td className="text-right tabular-nums">
                      {row.avgReturn == null ? "—" : formatReturn(row.avgReturn)}
                    </td>
                  </tr>
                ))
              : traders.slice(0, 25).map((row, index) => (
                  <tr key={row.address} className="border-t border-line">
                    <td className="py-2 tabular-nums">{index + 1}</td>
                    <td>
                      <a
                        href={row.explorer}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-primary"
                      >
                        {shortAddress(row.address)}
                      </a>
                    </td>
                    <td
                      className={`text-right tabular-nums ${row.pnl >= 0 ? "text-up" : "text-down"}`}
                    >
                      {row.pnlLabel}
                    </td>
                    <td className="text-right tabular-nums">
                      {row.winRate == null ? "—" : `${Math.round(row.winRate * 100)}%`}
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
        {board.isError ? <p className="mt-4 text-sm text-muted">Comments coming soon</p> : null}
        {!board.isError && tab === "callers" && !callers.length && !board.data?.notice ? (
          <p className="mt-4 text-sm text-muted">No calls yet.</p>
        ) : null}
        {!board.isError && tab === "traders" && !traders.length ? (
          <p className="mt-4 text-sm text-muted">No onchain PnL yet.</p>
        ) : null}
      </div>
    </Shell>
  );
}
