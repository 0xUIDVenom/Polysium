import { useMemo, useState } from "react";
import { Mark } from "@/components/mark";
import { padFlatSeries } from "@/lib/chart-series";

const COLORS = ["#8b9cff", "#1f9d55", "#6e7cf5", "#e23b4a", "#c5ceff"];

type Series = { name: string; data: number[] };

export function PriceChart({
  series,
  height = 280,
  mode = "pct",
  target,
  targetLabel = "Target",
  failed = false,
  onRetry,
}: {
  series: Series[];
  height?: number;
  mode?: "pct" | "price";
  target?: number;
  targetLabel?: string;
  failed?: boolean;
  onRetry?: () => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const padR = 46;
  const padY = 16;
  const plotW = width - padR;
  const plotH = height - padY * 2;
  const plotted = useMemo(() => series.map((item) => ({ name: item.name, ...padFlatSeries(item.data) })), [series]);
  const noTrades = plotted.length === 0 || plotted.every((item) => item.empty);
  const flatOnly = plotted.every((item) => item.flat);
  const values = plotted.flatMap((item) => item.points);
  const min = mode === "pct" || values.length === 0 ? 0 : Math.min(...values, target ?? Infinity) * 0.998;
  const max = mode === "pct" || values.length === 0 ? 100 : Math.max(...values, target ?? -Infinity) * 1.002;
  const span = max - min || 1;
  const ticks = mode === "pct" ? [0, 25, 50, 75, 100] : [min, min + span / 2, max];

  const paths = useMemo(
    () =>
      plotted.map((item) => {
        const pts = item.points.map((value, index) => {
          const x = item.points.length === 1 ? plotW / 2 : (index / (item.points.length - 1)) * plotW;
          const y = padY + (1 - (value - min) / span) * plotH;
          return [x, y] as const;
        });
        return { name: item.name, pts, d: smooth(pts) };
      }),
    [plotted, min, span, plotW, plotH],
  );

  if (noTrades) {
    return (
      <div className="grid place-items-center text-sm text-muted" style={{ height }}>
        No trades yet
      </div>
    );
  }

  if (failed) {
    return (
      <div className="grid place-items-center rounded-xl border border-line bg-surface text-sm text-muted" style={{ height }}>
        <div className="text-center">
          <p>Couldn't load the chart.</p>
          <button className="mt-3 h-9 rounded-lg border border-line px-4 text-xs font-semibold text-fg" onClick={onRetry}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const index = hover ?? (paths[0]?.pts.length ?? 1) - 1;
  const guide = paths[0]?.pts[Math.min(index, (paths[0]?.pts.length ?? 1) - 1)];

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-3 text-xs">
        {plotted.map((item, i) => (
          <span key={item.name} className="inline-flex items-center gap-1.5 tabular-nums">
            <span className="size-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
            {item.name}
            <span className="text-muted">{fmt(item.points[Math.min(index, item.points.length - 1)] ?? 0, mode)}</span>
          </span>
        ))}
      </div>
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full"
          role="img"
          aria-label="Price chart"
          onMouseMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const x = ((event.clientX - rect.left) / rect.width) * width;
            const n = paths[0]?.pts.length ?? 1;
            const next = Math.max(0, Math.min(n - 1, Math.round((x / plotW) * (n - 1))));
            setHover(next);
          }}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((tick) => {
            const y = padY + (1 - (tick - min) / span) * plotH;
            return (
              <g key={tick}>
                <line x1={0} x2={plotW} y1={y} y2={y} stroke="#2c313a" strokeDasharray="3 4" strokeWidth="1" />
                <text x={width - 4} y={y + 3} textAnchor="end" fill="#9aa3af" fontSize="11" fontFamily="Instrument Sans, sans-serif">
                  {mode === "pct" ? `${tick}%` : tick.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                </text>
              </g>
            );
          })}
          {target != null ? (
            <g>
              <line
                x1={0}
                x2={plotW}
                y1={padY + (1 - (target - min) / span) * plotH}
                y2={padY + (1 - (target - min) / span) * plotH}
                stroke="#8b9cff"
                strokeDasharray="4 4"
                strokeWidth="1.5"
              />
              <rect x={8} y={padY + (1 - (target - min) / span) * plotH - 16} width="52" height="16" rx="8" fill="#1c1f27" stroke="#8b9cff" />
              <text x={34} y={padY + (1 - (target - min) / span) * plotH - 5} textAnchor="middle" fill="#8b9cff" fontSize="10">
                {targetLabel}
              </text>
            </g>
          ) : null}
          {paths.map((item, i) => (
            <path key={item.name} d={item.d} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {guide && (!flatOnly || hover != null) ? <line x1={guide[0]} x2={guide[0]} y1={padY} y2={height - padY} stroke="#9aa3af" strokeOpacity="0.45" strokeWidth="1" /> : null}
          {paths.map((item, i) => {
            const pt = item.pts[Math.min(index, item.pts.length - 1)];
            if (!pt) return null;
            const live = hover == null;
            return (
              <g key={`${item.name}-dot`}>
                {live ? <circle className="pulse-dot" cx={pt[0]} cy={pt[1]} r="7" fill={COLORS[i % COLORS.length]} /> : null}
                <circle cx={pt[0]} cy={pt[1]} r="3" fill={COLORS[i % COLORS.length]} />
              </g>
            );
          })}
        </svg>
        <Mark className="pointer-events-none absolute right-12 bottom-3 size-8 opacity-20" />
        {guide && hover != null ? (
          <div
            className="pointer-events-none absolute rounded-lg border border-line bg-bg/95 px-2 py-1 text-xs tabular-nums"
            style={{ left: `${(guide[0] / width) * 100}%`, top: 8 }}
          >
            {plotted.map((item) => (
              <div key={item.name}>
                {item.name} {fmt(item.points[hover] ?? item.points.at(-1) ?? 0, mode)}
              </div>
            ))}
            <div className="text-muted">{tipDate(hover, series[0]?.data.length ?? 1)}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function fmt(value: number, mode: "pct" | "price") {
  if (mode === "pct") return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 100 ? 2 : 0 });
}

function tipDate(index: number, length: number) {
  const hoursAgo = length - 1 - index;
  const date = new Date(Date.UTC(2026, 11, 8, 18 - hoursAgo));
  return date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

function smooth(pts: readonly (readonly [number, number])[]) {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0][0]} ${pts[0][1]}`;
  let d = `M ${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d;
}
