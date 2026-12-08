import { useState } from "react";
import { toast } from "sonner";
import type { Market } from "@/lib/markets";
import { money } from "@/lib/markets";
import { useBook } from "@/lib/book";

const chips = [1, 5, 10, 100];

export function TradeTicket({
  market,
  outcomeId,
  side,
  onOutcome,
  onSide,
}: {
  market: Market;
  outcomeId?: string;
  side?: "yes" | "no" | "long" | "short";
  onOutcome?: (id: string) => void;
  onSide?: (side: "yes" | "no" | "long" | "short") => void;
}) {
  const quotes = useBook((s) => s.quotes);
  const cash = useBook((s) => s.cash);
  const signedIn = useBook((s) => s.signedIn);
  const openAuth = useBook((s) => s.openAuth);
  const buyEvent = useBook((s) => s.buyEvent);
  const tradePerp = useBook((s) => s.tradePerp);
  const [localOutcome, setLocalOutcome] = useState(market.outcomes[0]?.id ?? "");
  const [localSide, setLocalSide] = useState<"yes" | "no" | "long" | "short">(market.kind === "perp" ? "long" : "yes");
  const [amount, setAmount] = useState("0");
  const [lev, setLev] = useState(10);
  const [tab, setTab] = useState<"buy" | "sell">("buy");

  const outcomeKey = outcomeId ?? localOutcome;
  const bookSide = side ?? localSide;
  const spend = Number(amount);
  const outcome = market.outcomes.find((o) => o.id === outcomeKey) ?? market.outcomes[0];
  const yesPx = outcome ? (quotes[outcome.id] ?? outcome.price) : 0;
  const unit =
    bookSide === "no" ? 100 - yesPx : bookSide === "yes" ? yesPx : quotes[`perp:${market.id}`] ?? market.perp?.price ?? 0;
  const qty =
    spend > 0 && unit > 0 ? (market.kind === "perp" ? (spend * lev) / unit : spend / (unit / 100)) : 0;

  function setSide(next: "yes" | "no" | "long" | "short") {
    if (onSide) onSide(next);
    else setLocalSide(next);
  }

  function submit() {
    if (!signedIn) {
      openAuth(true);
      return;
    }
    if (!(spend > 0)) {
      toast.error("Indiquez un montant");
      return;
    }
    const err =
      market.kind === "perp"
        ? tradePerp(market.id, bookSide === "short" ? "short" : "long", spend)
        : outcome
          ? buyEvent(market.id, outcome.id, bookSide === "no" ? "no" : "yes", spend)
          : "Rien à négocier";
    if (err) toast.error(err);
    else toast.success(`Exécuté ${money(spend, 2)}`);
  }

  return (
    <aside className="rounded-2xl border border-line bg-surface p-4 lg:sticky lg:top-24">
      {market.kind === "perp" ? (
        <>
          <div className="mb-3 flex gap-3 text-sm">
            <span className="font-semibold">Ordre au marché</span>
            <span className="text-muted">Ordre limité</span>
          </div>
          <div className="grid grid-cols-2 rounded-lg bg-surface-2 p-1">
            <button
              onClick={() => setSide("long")}
              className={`h-9 rounded-md text-sm font-semibold ${bookSide === "long" ? "bg-up text-primary-ink" : "text-muted"}`}
            >
              Long
            </button>
            <button
              onClick={() => setSide("short")}
              className={`h-9 rounded-md text-sm font-semibold ${bookSide === "short" ? "bg-down text-primary-ink" : "text-muted"}`}
            >
              Short
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between text-sm">
            <div className="flex gap-3">
              <button className={`font-semibold ${tab === "buy" ? "text-fg" : "text-muted"}`} onClick={() => setTab("buy")}>
                Acheter
              </button>
              <button
                className={`font-semibold ${tab === "sell" ? "text-fg" : "text-muted"}`}
                onClick={() => {
                  setTab("sell");
                  setSide("no");
                }}
              >
                Vendre
              </button>
            </div>
            <span className="text-xs text-faint">Ordre au marché</span>
          </div>
          {outcome ? <p className="mb-2 truncate text-sm font-medium">{outcome.name}</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setSide("yes")}
              className={`h-11 rounded-lg text-sm font-semibold ${bookSide === "yes" ? "bg-up text-primary-ink" : "bg-yes text-yes-fg"}`}
            >
              Oui {Math.round(yesPx)}¢
            </button>
            <button
              onClick={() => setSide("no")}
              className={`h-11 rounded-lg text-sm font-semibold ${bookSide === "no" ? "bg-down text-primary-ink" : "bg-no text-no-fg"}`}
            >
              Non {Math.round(100 - yesPx)}¢
            </button>
          </div>
          {market.outcomes.length > 2 ? (
            <div className="mt-3 space-y-1">
              {market.outcomes.map((o) => (
                <button
                  key={o.id}
                  onClick={() => (onOutcome ? onOutcome(o.id) : setLocalOutcome(o.id))}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-2 text-sm ${
                    o.id === outcome?.id ? "bg-surface-2" : ""
                  }`}
                >
                  <span className="truncate">{o.name}</span>
                  <span className="tabular-nums text-muted">{Math.round(quotes[o.id] ?? o.price)}¢</span>
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
      <p className="mt-4 text-sm text-muted">Montant</p>
      <div className="mt-1 flex items-center justify-end">
        <span className="text-3xl font-semibold text-faint">$</span>
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          className="w-28 bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
          aria-label="Montant"
        />
      </div>
      <p className="text-right text-xs text-faint">{money(cash, 2)} disponible</p>
      <div className="mt-3 flex gap-2">
        {chips.map((c) => (
          <button
            key={c}
            onClick={() => setAmount(String((Number(amount) || 0) + c))}
            className="h-8 flex-1 rounded-lg bg-surface-2 text-xs font-semibold text-muted"
          >
            +${c}
          </button>
        ))}
      </div>
      {market.kind === "perp" ? (
        <label className="mt-4 block text-sm">
          <span className="flex items-center justify-between">
            Levier <span className="rounded-md bg-surface-2 px-2 py-0.5 text-xs">{lev}×</span>
          </span>
          <input
            type="range"
            min={1}
            max={50}
            value={lev}
            onChange={(e) => setLev(Number(e.target.value))}
            className="mt-2 w-full accent-primary"
          />
          <span className="mt-1 block text-xs text-faint">Notionnel affiché {money(spend * lev || 0, 2)}. Le cash débité reste le montant.</span>
        </label>
      ) : (
        <p className="mt-3 text-xs text-faint">
          {qty > 0 ? `${qty.toFixed(1)} contrats · payout max ${money(qty, 2)}` : "Le prix en cents est la chance implicite."}
        </p>
      )}
      <button onClick={submit} className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink">
        {signedIn ? "Négocier" : "S'inscrire pour négocier"}
      </button>
      <p className="mt-3 text-center text-xs text-faint">Exécution papier au prix affiché. Démo, sans frais.</p>
    </aside>
  );
}
