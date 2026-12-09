import type { CallerStats, ScoreCall } from "@/lib/social/types";

/** Outcome 0 is the YES (or Up) price. Outcome 1 is the other side. */
export function sidePrice(yes: number, outcome: number): number {
  return outcome === 0 ? yes : 1 - yes;
}

export function callReturn(p0: number, p: number, status?: ScoreCall["status"]): number {
  if (status === "void") return 0;
  if (status === "won") return p0 === 0 ? 0 : (1 - p0) / p0;
  if (status === "lost") return -1;
  return p0 === 0 ? 0 : (p - p0) / p0;
}

export function edgeCents(p0: number, p: number): number {
  return 100 * (p - p0);
}

export function callEdge(call: ScoreCall): number | null {
  if (call.status === "void") return null;
  const mark = call.status === "won" ? 1 : call.status === "lost" ? 0 : call.mark;
  const edge = edgeCents(call.entry, mark);
  return call.status === "open" ? edge * 0.5 : edge;
}

/** n < 3 → null, else round(50 + 50 × tanh((Σ e) / (n + 5) / 15)). */
export function scoreFromEdges(edges: number[]): number | null {
  const n = edges.length;
  if (n < 3) return null;
  const sum = edges.reduce((total, edge) => total + edge, 0);
  return Math.round(50 + 50 * Math.tanh(sum / (n + 5) / 15));
}

export function callerStats(calls: ScoreCall[]): CallerStats {
  const edges: number[] = [];
  let wins = 0;
  let resolved = 0;
  let returnSum = 0;
  let returnN = 0;
  const newestFirst = [...calls];
  for (const call of calls) {
    if (call.status === "void") continue;
    const edge = callEdge(call);
    if (edge == null) continue;
    edges.push(edge);
    const ret = callReturn(call.entry, call.mark, call.status);
    returnSum += ret;
    returnN += 1;
    if (call.status !== "open") {
      resolved += 1;
      if (call.status === "won") wins += 1;
    }
  }
  let streak = 0;
  for (const call of newestFirst) {
    if (call.status === "open" || call.status === "void") continue;
    if (call.status !== "won") break;
    streak += 1;
  }
  const avgEdgeC = edges.length ? edges.reduce((t, e) => t + e, 0) / edges.length : 0;
  return {
    n: edges.length,
    wins,
    resolved,
    winRate: resolved ? wins / resolved : 0,
    roi: returnN ? returnSum / returnN : 0,
    avgEdgeC,
    streak,
    score: scoreFromEdges(edges),
  };
}

export function formatPct(value: number): string {
  const pct = Math.round(value * 1000) / 10;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}
