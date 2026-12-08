import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { useCallerBoard, useLeaderboard } from "@/lib/social/hooks";
import { demoMode } from "@/lib/demo";
import { DEMO_YOU } from "@/lib/social/types";

export const Route = createFileRoute("/leaderboard")({
  head: () => ({ meta: [{ title: "Leaderboard · Polysium" }] }),
  component: BoardPage,
});

function BoardPage() {
  const [tab, setTab] = useState<"traders" | "callers">("traders");
  const traders = useLeaderboard();
  const callers = useCallerBoard();
  const rows = (tab === "traders" ? traders.data : callers.data) ?? [];
  const visible = tab === "callers" ? rows.filter((row) => row.calls >= 3) : rows;
  return (
    <Shell>
      <h1 className="text-2xl font-semibold">Leaderboard</h1>
      <div className="mt-3 flex gap-3 text-sm">
        <button className={tab === "traders" ? "font-semibold" : "text-muted"} onClick={() => setTab("traders")}>Traders</button>
        <button className={tab === "callers" ? "font-semibold" : "text-muted"} onClick={() => setTab("callers")}>Callers</button>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-faint">
            <tr><th>#</th><th>Name</th><th className="text-right">{tab === "traders" ? "PnL" : "Score"}</th><th className="text-right">Win</th></tr>
          </thead>
          <tbody>
            {visible.slice(0, 25).map((row, index) => (
              <tr key={row.address} className="border-t border-line">
                <td className="py-2 tabular-nums">{index < 3 ? ["1", "2", "3"][index] : index + 1}</td>
                <td><Link to="/profile/$address" params={{ address: row.handle }} className="hover:text-primary">{row.handle}</Link></td>
                <td className="text-right tabular-nums">{tab === "traders" ? `$${Math.round(row.pnl)}` : row.score ?? "—"}</td>
                <td className="text-right tabular-nums">{Math.round(row.winRate * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length ? (
          <p className="mt-4 text-sm text-muted">
            {demoMode ? "No rows yet." : "No onchain PnL or volume to rank yet. This launch does not invent a leaderboard."}
          </p>
        ) : null}
      </div>
      <p className="mt-4 rounded-xl border border-line bg-surface px-3 py-2 text-sm">You · {DEMO_YOU.slice(0, 6)}…{DEMO_YOU.slice(-3)}</p>
    </Shell>
  );
}
