import { useEffect, useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Tone = "up" | "down" | "info" | "series";

type Props = {
  data: number[];
  tone?: Tone;
  height?: number;
  axis?: boolean;
};

const stroke: Record<Tone, string> = {
  up: "#3dce86",
  down: "#ff5d6c",
  info: "#5b8cff",
  series: "#d5d8de",
};

const palette = ["#3b82f6", "#eab308", "#fb923c", "#38bdf8", "#c084fc"];

export function Spark({ data, tone = "up", height = 72, axis = false }: Props) {
  const [ready, setReady] = useState(false);
  const gid = useId().replace(/:/g, "");
  useEffect(() => setReady(true), []);
  const rows = data.map((p, i) => ({ i, p }));
  if (!ready) return <div style={{ height }} />;
  const color = stroke[tone];
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 6, right: axis ? 8 : 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {axis ? (
            <YAxis
              orientation="right"
              mirror
              tick={{ fill: "var(--color-faint)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={36}
              domain={["dataMin", "dataMax"]}
            />
          ) : null}
          <Area
            type="monotone"
            dataKey="p"
            stroke={color}
            strokeWidth={1.75}
            fill={`url(#${gid})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MultiSpark({
  series,
  height = 92,
}: {
  series: { key: string; tone: Tone; data: number[] }[];
  height?: number;
}) {
  return (
    <ProbabilityChart
      height={height}
      series={series.map((s, i) => ({
        key: s.key,
        name: s.key,
        color: stroke[s.tone] ?? palette[i % palette.length],
        data: s.data,
      }))}
      showLegend={false}
    />
  );
}

export function ProbabilityChart({
  series,
  height = 320,
  showLegend = true,
}: {
  series: { key: string; name: string; color?: string; data: number[] }[];
  height?: number;
  showLegend?: boolean;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const painted = series.map((s, i) => ({ ...s, color: s.color ?? palette[i % palette.length] }));
  const len = painted[0]?.data.length ?? 0;
  const months = ["sept.", "oct.", "nov.", "déc."];
  const rows = Array.from({ length: len }, (_, i) => {
    const row: Record<string, number | string> = { i };
    for (const s of painted) row[s.key] = s.data[i] ?? 0;
    return row;
  });
  if (!ready) return <div style={{ height }} />;
  return (
    <div>
      {showLegend ? (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {painted.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: s.color }} />
              {s.name} {Math.round(s.data[s.data.length - 1] ?? 0)}%
            </span>
          ))}
        </div>
      ) : null}
      <div className="relative" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 12, right: 56, left: 0, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--color-line)" strokeDasharray="3 6" />
            <XAxis
              dataKey="i"
              tickFormatter={(i) => months[Math.min(months.length - 1, Math.floor((Number(i) / Math.max(1, len - 1)) * (months.length - 1)))]}
              ticks={months.map((_, i) => Math.round((i / (months.length - 1)) * Math.max(0, len - 1)))}
              tick={{ fill: "var(--color-faint)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="right"
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              tickFormatter={(v) => `${v}%`}
              tick={{ fill: "var(--color-faint)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={48}
            />
            <Tooltip
              contentStyle={{ background: "#14161a", border: "1px solid #2a2e35", borderRadius: 8, fontSize: 12 }}
              formatter={(v, n) => [`${Math.round(Number(v))}%`, painted.find((s) => s.key === n)?.name ?? n]}
            />
            {painted.map((s) => (
              <Line
                key={s.key}
                type="stepAfter"
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={1.6}
                dot={false}
                isAnimationActive={false}
              />
            ))}
            {painted.map((s) => (
              <ReferenceDot
                key={`${s.key}-end`}
                x={len - 1}
                y={s.data[s.data.length - 1] ?? 0}
                r={3.5}
                fill={s.color}
                stroke="none"
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function ribbon(anchor: number, salt: number) {
  let v = Math.min(68, Math.max(32, anchor + (salt % 2 === 0 ? -8 : 6)));
  const pts: number[] = [];
  for (let i = 0; i < 22; i++) {
    if (i % 5 === 0) v += ((salt + i) % 5) - 2;
    v = Math.min(74, Math.max(26, v));
    pts.push(v);
  }
  return pts;
}

export function MatchChart({
  left,
  right,
  leftName,
  rightName,
}: {
  left: number;
  right: number;
  leftName: string;
  rightName: string;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const leftAnchor = Math.round(left);
  const rightAnchor = Math.round(right);
  const aBody = useMemo(() => ribbon(leftAnchor, 3), [leftAnchor]);
  const bBody = useMemo(() => ribbon(rightAnchor, 8), [rightAnchor]);
  const a = [...aBody, left, left];
  const b = [...bBody, right, right];
  const rows = a.map((v, i) => ({ i, a: v, b: b[i] ?? v }));
  const times = ["4pm", "8pm", "12am", "4am", "8am", "12pm"];
  const spanLo = Math.min(left, right, 36);
  const spanHi = Math.max(left, right, 64);
  const lo = Math.max(0, Math.floor((spanLo - 8) / 10) * 10);
  const hi = Math.min(100, Math.ceil((spanHi + 8) / 10) * 10);
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += 10) ticks.push(t);
  if (!ready) return <div className="h-56" />;
  const last = rows.length - 1;
  return (
    <div className="relative h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 36, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#2a2e35" strokeDasharray="2 6" />
          <XAxis
            dataKey="i"
            ticks={times.map((_, i) => Math.round((i / (times.length - 1)) * last))}
            tickFormatter={(i) => times[Math.min(times.length - 1, Math.round((Number(i) / last) * (times.length - 1)))]}
            tick={{ fill: "#6f7580", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            orientation="right"
            domain={[lo, hi]}
            ticks={ticks}
            tickFormatter={(v) => `${v}%`}
            tick={{ fill: "#6f7580", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={36}
          />
          <Line type="stepAfter" dataKey="a" stroke="#3dce86" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line type="stepAfter" dataKey="b" stroke="#ff5d6c" strokeWidth={2} dot={false} isAnimationActive={false} />
          <ReferenceDot x={last} y={left} r={3} fill="#3dce86" stroke="none" />
          <ReferenceDot x={last} y={right} r={3} fill="#ff5d6c" stroke="none" />
        </LineChart>
      </ResponsiveContainer>
      <Tip name={leftName} value={left} color="#3dce86" lo={lo} hi={hi} />
      <Tip name={rightName} value={right} color="#ff5d6c" lo={lo} hi={hi} />
    </div>
  );
}

function Tip({ name, value, color, lo, hi }: { name: string; value: number; color: string; lo: number; hi: number }) {
  const clamped = Math.min(hi, Math.max(lo, value));
  const top = ((hi - clamped) / (hi - lo)) * 100;
  return (
    <p
      className="pointer-events-none absolute right-9 -translate-y-1/2 text-right text-xs leading-tight font-semibold"
      style={{ top: `${top}%`, color }}
    >
      {name}
      <br />
      {Math.round(value)}%
    </p>
  );
}
