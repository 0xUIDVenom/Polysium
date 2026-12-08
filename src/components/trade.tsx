import { useState } from "react";
import { toast } from "sonner";
import type { Market } from "@/lib/markets";
import { money } from "@/lib/markets";
import { useBook } from "@/lib/book";
import { SoonBanner } from "@/components/soon";
import { ChainTicket } from "@/components/chain-ticket";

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
  const mode = useBook((s) => s.mode);

  if (market.kind === "perp") {
    return (
      <aside className="rounded-2xl border border-line bg-surface p-4">
        <SoonBanner product="Perps" />
        <p className="text-sm text-muted">This reference print is not a contract. Outcome markets are on the Predict board.</p>
      </aside>
    );
  }
  if (mode === "testnet" && market.onchainId != null) {
    return <ChainTicket market={market} outcomeId={outcomeId} onOutcome={onOutcome} />;
  }

  const outcomeKey = outcomeId ?? localOutcome;
  const bookSide = side ?? localSide;
  const spend = Number(amount);
  const outcome = market.outcomes.find((o) => o.id === outcomeKey) ?? market.outcomes[0];
  const yesPx = outcome ? (quotes[outcome.id] ?? outcome.price) : 0;
  const unit =
    bookSide === "no" ? 100 - yesPx : bookSide === "yes" ? yesPx : quotes[`perp:${market.id}`] ?? market.perp?.price ?? 0;
  const qty =
    spend > 0 && unit > 0 ? spend / (unit / 100) : 0;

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
      toast.error("Enter an amount");
      return;
    }
    const err = outcome
      ? buyEvent(market.id, outcome.id, bookSide === "no" ? "no" : "yes", spend)
      : "Nothing to trade";
    if (err) toast.error(err);
    else toast.success(`Filled ${money(spend, 2)}`);
  }

  return (
    <aside className="rounded-2xl border border-line bg-surface p-4 lg:sticky lg:top-24">
      <>
          <div className="mb-3 flex items-center justify-between text-sm">
            <div className="flex gap-3">
              <button className={`font-semibold ${tab === "buy" ? "text-fg" : "text-muted"}`} onClick={() => setTab("buy")}>
                Buy
              </button>
              <button
                className={`font-semibold ${tab === "sell" ? "text-fg" : "text-muted"}`}
                onClick={() => {
                  setTab("sell");
                  setSide("no");
                }}
              >
                Sell
              </button>
            </div>
            <span className="text-xs text-faint">Market order</span>
          </div>
          {outcome ? <p className="mb-2 truncate text-sm font-medium">{outcome.name}</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setSide("yes")}
              className={`h-11 rounded-lg text-sm font-semibold ${bookSide === "yes" ? "bg-up text-primary-ink" : "bg-yes text-yes-fg"}`}
            >
              Yes {Math.round(yesPx)}¢
            </button>
            <button
              onClick={() => setSide("no")}
              className={`h-11 rounded-lg text-sm font-semibold ${bookSide === "no" ? "bg-down text-primary-ink" : "bg-no text-no-fg"}`}
            >
              No {Math.round(100 - yesPx)}¢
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
      <p className="mt-4 text-sm text-muted">Amount</p>
      <div className="mt-1 flex items-center justify-end">
        <span className="text-3xl font-semibold text-faint">$</span>
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          className="w-28 bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
          aria-label="Amount"
        />
      </div>
      <p className="text-right text-xs text-faint">{money(cash, 2)} sample balance</p>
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
      <p className="mt-3 text-xs text-faint">
        {qty > 0 ? `${qty.toFixed(1)} contracts · max payout ${money(qty, 2)}` : "Each winning share pays 1 collateral unit."}
      </p>
      <button onClick={submit} className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink">
        {signedIn ? "Trade demo" : "Enter demo to trade"}
      </button>
      <p className="mt-3 text-center text-xs text-faint">Demo fill at the shown price. Fees on the live book default to 0.</p>
    </aside>
  );
}
