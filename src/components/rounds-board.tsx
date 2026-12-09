import { useEffect, useState } from "react";
import { Bookmark, ChevronDown, Share2 } from "lucide-react";
import { PriceChart } from "@/components/price-chart";
import { AERO_HYPE_USDC, RAMSES_HYPE_USDC } from "@/lib/elysium-dex";
import { toast } from "sonner";

export type RoundPill = {
  lock: number;
  label: string;
  kind: "past" | "live" | "next" | "later";
  result?: "up" | "down" | "refund";
};

export type RoundsView = {
  demo: boolean;
  deployed: boolean;
  symbol: string;
  paused: boolean;
  priceToBeat: number | null;
  current: number | null;
  series: number[] | null;
  comingSoon: boolean;
  countdown: number | null;
  rangeLabel: string;
  betClosesLabel: string;
  betRangeLabel: string;
  upPool: number;
  downPool: number;
  feeBps: number;
  minMoveBps: number;
  walletCap: number;
  roundCap: number;
  pills: RoundPill[];
  canBet: boolean;
  busy: boolean;
  betLockLabel: string;
  onBet: (up: boolean, units: bigint) => void;
  onSettle: () => void;
  onSnapshot: () => void;
  onClaim: (lock: number) => void;
};

const TAPS = [
  { label: "$0.50", usd: 0.5, units: 500_000n },
  { label: "$1", usd: 1, units: 1_000_000n },
  { label: "$2", usd: 2, units: 2_000_000n },
];

export function RoundsBoard(props: RoundsView) {
  const [side, setSide] = useState<"up" | "down">("up");
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [pastOpen, setPastOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const next = props.pills.find((pill) => pill.kind === "next");
  const selected = props.pills.find((pill) => pill.lock === picked) ?? next ?? props.pills.find((pill) => pill.kind === "live");
  const claimPill = selected?.kind === "past" ? selected : props.pills.find((pill) => pill.kind === "past");
  const bettingThis = selected?.kind === "next" && props.canBet;
  const delta = props.priceToBeat != null && props.current != null ? props.current - props.priceToBeat : null;
  const mm = props.countdown == null ? "--" : String(Math.floor(props.countdown / 60)).padStart(2, "0");
  const ss = props.countdown == null ? "--" : String(props.countdown % 60).padStart(2, "0");
  const upCents = cents(props.upPool, props.downPool);
  const downCents = cents(props.downPool, props.upPool);

  return (
    <div className="grid gap-4 pb-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <header className="flex items-start justify-between gap-3 lg:col-start-1">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/icons/assets/hype.svg" alt="" className="size-12 rounded-xl bg-surface-2 p-1.5" />
          <div className="min-w-0">
            <h1 className="text-lg font-semibold leading-tight sm:text-2xl">HYPE Up or Down · 5m</h1>
            <p className="mt-0.5 text-sm text-muted">{props.rangeLabel}</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <button
            type="button"
            aria-label="Share this round"
            className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface hover:text-fg"
            onClick={() => {
              void navigator.clipboard.writeText(window.location.href).then(() => toast.success("Link copied"));
            }}
          >
            <Share2 className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Bookmark this round"
            aria-pressed={saved}
            className="grid size-10 place-items-center rounded-lg text-muted hover:bg-surface hover:text-fg"
            onClick={() => setSaved((value) => !value)}
          >
            <Bookmark className={`size-4 ${saved ? "fill-glow text-glow" : ""}`} />
          </button>
        </div>
      </header>

      <section className="lg:col-start-1">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-8">
            <div>
              <p className="text-xs text-muted">Price to beat</p>
              <p className="text-2xl font-semibold tabular-nums">{props.priceToBeat == null ? "—" : money(props.priceToBeat)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Current price</p>
              <p className={`text-2xl font-semibold tabular-nums ${delta == null ? "" : delta >= 0 ? "text-up" : "text-down"}`}>
                {props.current == null ? "—" : money(props.current)}
                {delta != null ? (
                  <span className="ml-2 text-sm font-semibold">
                    {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(2)}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
          <div className="text-right" aria-live="polite">
            {props.comingSoon || props.countdown == null ? (
              <p className="text-lg font-semibold">{props.comingSoon ? "Coming soon" : "—"}</p>
            ) : (
              <p className="text-3xl font-semibold tabular-nums tracking-tight text-down">
                {mm}
                <span className="mx-1 text-lg text-muted">:</span>
                {ss}
              </p>
            )}
            {props.comingSoon || props.countdown == null ? null : <p className="text-[10px] font-semibold tracking-widest text-muted">MIN · SEC</p>}
          </div>
        </div>
        <div className="mt-4">
          {props.series && props.priceToBeat != null ? (
            <PriceChart series={[{ name: "HYPE", data: props.series }]} mode="price" target={props.priceToBeat} targetLabel="Target" height={300} />
          ) : (
            <div className="grid h-[220px] place-items-center rounded-xl border border-dashed border-line text-sm text-muted">
              {props.deployed ? "The price line appears after the lock, from the two pool averages." : "No round is onchain yet, so there is no price line."}
            </div>
          )}
          {props.demo ? <p className="mt-1 text-xs text-muted">Demo prices. Mainnet reads the chain.</p> : null}
        </div>
      </section>

      <aside className="space-y-4 lg:col-start-2 lg:row-span-5 lg:row-start-1">
        <section className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center gap-2">
            <img src="/icons/assets/hype.svg" alt="" className="size-8 rounded-lg bg-bg p-1" />
            <p className="text-sm font-semibold">HYPE Up or Down · 5m</p>
          </div>
          <p className="mt-3 rounded-lg bg-bg px-3 py-2 text-sm font-semibold">
            {props.comingSoon ? "Coming soon. No round is onchain yet." : `Betting on the round that locks at ${props.betLockLabel} UTC.`}
          </p>
          <div className="mt-3 flex gap-4 border-b border-line text-sm font-semibold">
            <button type="button" className={`pb-2 ${tab === "buy" ? "border-b-2 border-fg" : "text-muted"}`} onClick={() => setTab("buy")}>
              Buy
            </button>
            <button type="button" className={`pb-2 ${tab === "sell" ? "border-b-2 border-fg" : "text-muted"}`} onClick={() => setTab("sell")}>
              Sell
            </button>
          </div>
          {tab === "sell" ? (
            <p className="mt-4 text-sm text-muted">A round cannot be sold before it settles. Claim pays the winner, or refunds a tie.</p>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={props.comingSoon || !props.canBet}
                  onClick={() => setSide("up")}
                  className={`h-12 rounded-xl text-sm font-semibold disabled:opacity-40 ${side === "up" ? "bg-yes text-yes-fg" : "border border-line text-up"}`}
                >
                  Up {props.comingSoon ? "—" : `${upCents}¢`}
                </button>
                <button
                  type="button"
                  disabled={props.comingSoon || !props.canBet}
                  onClick={() => setSide("down")}
                  className={`h-12 rounded-xl text-sm font-semibold disabled:opacity-40 ${side === "down" ? "bg-no text-no-fg" : "border border-line text-down"}`}
                >
                  Down {props.comingSoon ? "—" : `${downCents}¢`}
                </button>
              </div>
              {props.comingSoon ? null : (
                <p className="mt-3 text-xs text-muted">
                  Payout estimate from the pools ({moneyPlain(props.upPool)} Up, {moneyPlain(props.downPool)} Down). The {props.feeBps / 100}% reserve fee comes out at settlement. A one-sided round refunds.
                </p>
              )}
              <p className="mt-3 text-sm font-semibold">One-tap buy</p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {TAPS.map((tap) => {
                  const win = estimateWin(tap.usd, side === "up" ? props.upPool : props.downPool, side === "up" ? props.downPool : props.upPool, props.feeBps);
                  const overCap = tap.usd > props.walletCap + 1e-9;
                  return (
                    <button
                      key={tap.label}
                      type="button"
                      disabled={!bettingThis || props.busy || overCap}
                      onClick={() => props.onBet(side === "up", tap.units)}
                      className="rounded-xl border border-line bg-bg px-2 py-3 text-center disabled:opacity-40"
                    >
                      <span className="block text-sm font-semibold">{tap.label}</span>
                      <span className="mt-1 block text-xs text-muted">{win == null ? "Refund if one-sided" : `est. win ${money(win)}`}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <p className={`mt-3 text-sm ${bettingThis ? "text-fg" : "text-down"}`}>
            {props.comingSoon
              ? "Coming soon. Buttons stay off until a round asset is onchain."
              : bettingThis
              ? `You are betting the next round, ${props.betRangeLabel}. Betting closes at ${props.betClosesLabel}.`
              : selected?.kind === "live"
                ? "This round is already live. You cannot bet it. The highlighted next pill is the one that takes bets."
                : props.paused
                  ? "This asset is paused. New bets are closed."
                  : "Pick the next round to bet. Later rounds are not open yet."}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button type="button" disabled={!props.deployed || props.busy} onClick={props.onSnapshot} className="h-10 rounded-lg border border-line text-xs font-semibold disabled:opacity-40">
              Snapshot
            </button>
            <button type="button" disabled={!props.deployed || props.busy} onClick={props.onSettle} className="h-10 rounded-lg border border-line text-xs font-semibold disabled:opacity-40">
              Settle
            </button>
            <button
              type="button"
              disabled={!props.deployed || props.busy || !claimPill}
              onClick={() => claimPill && props.onClaim(claimPill.lock)}
              className="h-10 rounded-lg bg-primary text-xs font-semibold text-primary-ink disabled:opacity-40"
            >
              {claimPill ? `Claim ${claimPill.label}` : "Claim"}
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-3">
          <p className="px-1 text-xs font-semibold tracking-wide text-muted">5 MIN</p>
          <MarketRow symbol="HYPE" active={!props.comingSoon} price={props.comingSoon ? null : props.current} />
          <MarketRow symbol="KNTQ" />
        </section>
      </aside>

      <section className="lg:col-start-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1 rounded-full border border-line bg-surface px-3 text-sm font-semibold"
              aria-expanded={pastOpen}
              onClick={() => setPastOpen((value) => !value)}
            >
              Past <ChevronDown className="size-4" />
            </button>
            {pastOpen ? (
              <ul className="absolute bottom-full z-10 mb-1 w-44 rounded-xl border border-line bg-surface p-1 shadow-lg">
                {props.pills.filter((pill) => pill.kind === "past").length === 0 ? <li className="px-2 py-1.5 text-sm text-muted">No settled rounds yet.</li> : null}
                {props.pills
                  .filter((pill) => pill.kind === "past")
                  .map((pill) => (
                    <li key={pill.lock}>
                      <button type="button" className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-bg" onClick={() => { setPicked(pill.lock); setPastOpen(false); }}>
                        <Dot result={pill.result} />
                        {pill.label}
                      </button>
                    </li>
                  ))}
              </ul>
            ) : null}
          </div>
          {props.pills
            .filter((pill) => pill.kind !== "past")
            .map((pill) => (
              <button
                key={pill.lock}
                type="button"
                onClick={() => setPicked(pill.lock)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ${
                  selected?.lock === pill.lock ? "bg-fg text-bg" : "border border-line bg-surface text-fg"
                }`}
              >
                {pill.kind === "live" ? <span className="size-2 rounded-full bg-down" /> : null}
                {pill.kind === "next" ? <span className="size-2 rounded-full bg-up" /> : null}
                {pill.label}
              </button>
            ))}
        </div>
      </section>

      <section className="lg:col-start-1">
        <h2 className="text-lg font-semibold">Rules</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          {props.comingSoon
            ? "Coming soon. No round asset is onchain, so there is no open window, no price, and no bet."
            : `Up wins if the end average is above the start average by at least ${props.minMoveBps} bps. The start average is the 5-minute TWAP over [L, L+5m]. The end average is the 5-minute TWAP over [L+5m, L+10m]. Both numbers come from the Aerodrome and Ramses HYPE/USDC pools, liquidity-weighted, and both pools must agree on the direction. Otherwise the round refunds, including a tie. Settled rounds pay a ${props.feeBps / 100}% fee to the reserve. Refunds pay no fee.`}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <RuleCard title="Source pools" body={`Ramses ${short(RAMSES_HYPE_USDC)} · Aerodrome ${short(AERO_HYPE_USDC)}`} />
          <RuleCard title="Resolver" body={props.comingSoon ? "Not live yet" : "Permissionless settle"} />
          <RuleCard title="Caps" body={props.comingSoon ? "Set when the asset is added" : `${money(props.walletCap)} per wallet · ${money(props.roundCap)} per round`} />
        </div>
      </section>
    </div>
  );
}

function MarketRow({ symbol, active, price }: { symbol: string; active?: boolean; price?: number | null }) {
  return (
    <div className={`mt-2 flex items-center gap-3 rounded-xl px-2 py-2 ${active ? "bg-bg" : "opacity-45"}`}>
      <img src={symbol === "HYPE" ? "/icons/assets/hype.svg" : "/icons/assets/khype.svg"} alt="" className="size-8 rounded-lg bg-surface-2 p-1" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{symbol} Up or Down · 5m</p>
        <p className="text-xs text-muted">{active ? "Open" : "Soon"}</p>
      </div>
      {active && price != null ? <p className="text-sm font-semibold tabular-nums">{money(price)}</p> : null}
    </div>
  );
}

function RuleCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs font-semibold text-muted">{title}</p>
      <p className="mt-1 break-all text-sm">{body}</p>
    </div>
  );
}

function Dot({ result }: { result?: "up" | "down" | "refund" }) {
  const color = result === "up" ? "bg-up" : result === "down" ? "bg-down" : "bg-muted";
  return <span className={`size-2.5 rounded-full ${color}`} />;
}

function cents(mine: number, other: number) {
  const total = mine + other;
  if (total <= 0) return 50;
  return Math.max(1, Math.min(99, Math.round((mine / total) * 100)));
}

function estimateWin(stake: number, mine: number, other: number, feeBps: number) {
  if (other <= 0) return null;
  const newMine = mine + stake;
  const pot = mine + other + stake;
  const gross = (pot * stake) / newMine;
  return gross * (1 - feeBps / 10_000) - stake;
}

function money(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function moneyPlain(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
}

function short(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
