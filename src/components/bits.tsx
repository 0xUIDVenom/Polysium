import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bookmark } from "lucide-react";
import type { Market, Outcome, Tone } from "@/lib/markets";
import { cardKind, compactUsd } from "@/lib/markets";
import { useBook } from "@/lib/book";
import { Crest } from "@/components/icons";
import { Spark } from "@/components/spark";

const textTone: Record<Tone, string> = {
  up: "text-up",
  info: "text-info",
  down: "text-down",
  series: "text-series",
};

export function LivePct({ value, className }: { value: number; className?: string }) {
  const prev = useRef(value);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value === prev.current) return;
    setDir(value > prev.current ? "up" : "down");
    prev.current = value;
    const t = window.setTimeout(() => setDir(null), 700);
    return () => window.clearTimeout(t);
  }, [value]);
  return (
    <span className={`tabular-nums ${className ?? ""} ${dir === "up" ? "flash-up" : dir === "down" ? "flash-down" : ""}`}>
      {Math.round(value)}%
    </span>
  );
}
export function priceOf(quotes: Record<string, number>, o: Outcome) {
  return quotes[o.id] ?? o.price;
}

export function Odds({ price }: { price: number }) {
  return (
    <span className="inline-flex min-h-9 min-w-16 items-center justify-center rounded-full border border-up/70 px-3 text-sm font-semibold text-up tabular-nums">
      {Math.round(price)}%
    </span>
  );
}

export function Avatar({ name }: { name: string }) {
  const tones = ["bg-up/15 text-up", "bg-info/15 text-info", "bg-down/15 text-down", "bg-surface-2 text-series"];
  const tone = tones[name.charCodeAt(0) % tones.length];
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${tone}`}>
      {initials}
    </span>
  );
}

function face(image: string) {
  return /briefing|speaker|flags|handshake|suits/.test(image);
}

export function MarketCard({ market }: { market: Market }) {
  const quotes = useBook((s) => s.quotes);
  const nav = useNavigate();
  const [saved, setSaved] = useState(false);
  const kind = cardKind(market);

  function open() {
    void nav({ to: "/market/$id", params: { id: market.id } });
  }

  return (
    <article className="card-lift flex min-h-56 flex-col rounded-2xl border border-line bg-surface p-3.5">
      <button onClick={open} className="text-left">
        <div className="flex items-start gap-2">
          {kind === "perp" && market.perp ? (
            <Crest id={market.id} name={market.perp.symbol} />
          ) : face(market.image) ? (
            <img src={market.image} alt="" className="size-8 shrink-0 rounded-full object-cover" />
          ) : (
            <Crest id={market.id} name={market.tag} />
          )}
          <span className="line-clamp-2 text-sm font-semibold leading-snug">{market.title}</span>
          {kind === "updown" ? <Gauge value={priceOf(quotes, market.outcomes[0])} /> : null}
          {kind === "perp" && market.perp ? (
            <span className="ml-auto shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-semibold text-faint">
              10×
            </span>
          ) : null}
        </div>
      </button>
      <div className="mt-3 flex flex-1 flex-col">
        {kind === "perp" && market.perp ? <PerpBody market={market} /> : null}
        {kind === "updown" ? <UpDown market={market} onOpen={open} /> : null}
        {kind === "h2h" || kind === "three" ? <Match market={market} onOpen={open} /> : null}
        {kind === "binary" ? <Binary market={market} onOpen={open} /> : null}
        {kind === "rows" ? <Rows market={market} onOpen={open} /> : null}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-faint">
        <span>
          {market.live ? (
            <span className="mr-1 inline-flex items-center gap-1 text-down">
              <span className="live-pip size-1.5 rounded-full bg-down" /> En direct
            </span>
          ) : null}
          {compactUsd(market.volume)} vol.
        </span>
        <button
          aria-label="Enregistrer"
          onClick={() => setSaved((v) => !v)}
          className={`grid size-8 place-items-center rounded-lg ${saved ? "text-fg" : "text-faint"}`}
        >
          <Bookmark className={`size-4 ${saved ? "fill-current" : ""}`} />
        </button>
      </div>
    </article>
  );
}

function Rows({ market, onOpen }: { market: Market; onOpen: () => void }) {
  const quotes = useBook((s) => s.quotes);
  return (
    <ul className="space-y-2">
      {market.outcomes.slice(0, 2).map((o) => {
        const px = priceOf(quotes, o);
        return (
          <li key={o.id} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm text-muted">{o.name}</span>
            <LivePct value={px} className="text-sm font-semibold" />
            <Tiny label="Oui" tone="yes" onClick={onOpen} />
            <Tiny label="Non" tone="no" onClick={onOpen} />
          </li>
        );
      })}
    </ul>
  );
}

function Binary({ market, onOpen }: { market: Market; onOpen: () => void }) {
  const quotes = useBook((s) => s.quotes);
  const yes = market.outcomes.find((o) => o.name === "Yes") ?? market.outcomes[0];
  const no = market.outcomes.find((o) => o.name === "No") ?? market.outcomes[1];
  const y = priceOf(quotes, yes);
  const n = no ? priceOf(quotes, no) : 100 - y;
  return (
    <div className="mt-auto grid grid-cols-2 gap-2">
      <Tiny label={`Oui ${Math.round(y)}%`} tone="yes" onClick={onOpen} wide />
      <Tiny label={`Non ${Math.round(n)}%`} tone="no" onClick={onOpen} wide />
    </div>
  );
}

function UpDown({ market, onOpen }: { market: Market; onOpen: () => void }) {
  return (
    <div className="mt-auto grid grid-cols-2 gap-2">
      <button onClick={onOpen} className="h-11 rounded-lg bg-up text-sm font-semibold text-primary-ink">
        Hausse
      </button>
      <button onClick={onOpen} className="h-11 rounded-lg bg-down text-sm font-semibold text-primary-ink">
        Baisse
      </button>
    </div>
  );
}

function Match({ market, onOpen }: { market: Market; onOpen: () => void }) {
  const quotes = useBook((s) => s.quotes);
  return (
    <div className="flex flex-1 flex-col">
      <ul className="space-y-2">
        {market.outcomes.map((o) => (
          <li key={o.id} className="flex items-center gap-2">
            <Crest name={o.name} />
            <span className="min-w-0 flex-1 truncate text-sm">{o.name}</span>
            <LivePct value={priceOf(quotes, o)} className={`text-sm font-semibold ${textTone[o.tone]}`} />
          </li>
        ))}
      </ul>
      <div className={`mt-auto grid gap-2 pt-3 ${market.outcomes.length > 2 ? "grid-cols-3" : "grid-cols-2"}`}>
        {market.outcomes.map((o) => (
          <button
            key={o.id}
            onClick={onOpen}
            className={`h-10 truncate rounded-lg px-2 text-xs font-semibold ${
              o.tone === "up"
                ? "bg-yes text-yes-fg"
                : o.tone === "down"
                  ? "bg-no text-no-fg"
                  : "bg-surface-2 text-muted"
            }`}
          >
            {o.name.split(" ")[0]}
          </button>
        ))}
      </div>
    </div>
  );
}

function PerpBody({ market }: { market: Market }) {
  const quotes = useBook((s) => s.quotes);
  const perp = market.perp!;
  const px = quotes[`perp:${market.id}`] ?? perp.price;
  const change = ((px - perp.history[0]) / perp.history[0]) * 100;
  const up = change >= 0;
  return (
    <Link to="/market/$id" params={{ id: market.id }} className="flex flex-1 flex-col">
      <Spark data={[...perp.history.slice(0, -1), px]} tone={up ? "up" : "down"} height={72} />
      <p className="mt-2 text-lg font-semibold tabular-nums">
        ${px >= 1000 ? px.toFixed(0) : px.toFixed(2)}{" "}
        <span className={`text-sm font-medium ${up ? "text-up" : "text-down"}`}>
          {up ? "+" : ""}
          {change.toFixed(2)}%
        </span>
      </p>
    </Link>
  );
}

function Tiny({
  label,
  tone,
  onClick,
  wide,
}: {
  label: string;
  tone: "yes" | "no";
  onClick: () => void;
  wide?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`${wide ? "h-10" : "h-8 min-w-12"} rounded-lg px-2 text-xs font-semibold ${
        tone === "yes" ? "bg-yes text-yes-fg" : "bg-no text-no-fg"
      }`}
    >
      {label}
    </button>
  );
}

function Gauge({ value }: { value: number }) {
  const offset = 50 - Math.max(0, Math.min(100, value)) / 2;
  return (
    <span className="ml-auto shrink-0 text-center">
      <svg viewBox="0 0 36 22" className="h-8 w-12" aria-hidden>
        <path d="M3 19a15 15 0 0 1 30 0" fill="none" stroke="var(--color-line)" strokeWidth="3" />
        <path
          d="M3 19a15 15 0 0 1 30 0"
          fill="none"
          stroke="var(--color-up)"
          strokeWidth="3"
          strokeDasharray="50"
          strokeDashoffset={offset}
        />
      </svg>
      <span className="block text-xs font-semibold text-up">{Math.round(value)}%</span>
    </span>
  );
}
