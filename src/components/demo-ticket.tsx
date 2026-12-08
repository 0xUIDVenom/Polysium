import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Market } from "@/lib/markets";
import { COLLATERAL_SYMBOL } from "@/lib/chains";
import { useDemoBook } from "@/lib/demo-book";
import { socialSource } from "@/lib/social/store";
import { parseTradeAmount } from "@/lib/tx";

const chips = [1, 5, 10, 100];

export function DemoTicket({
  market,
  outcomeId,
  onOutcome,
}: {
  market: Market;
  outcomeId?: string;
  onOutcome?: (id: string) => void;
}) {
  const enter = useDemoBook((s) => s.enter);
  const entered = useDemoBook((s) => s.entered);
  const cash = useDemoBook((s) => s.cash);
  const positions = useDemoBook((s) => s.positions);
  const buy = useDemoBook((s) => s.buy);
  const sell = useDemoBook((s) => s.sell);
  const [amount, setAmount] = useState("10");
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const outcome = market.outcomes.find((item) => item.id === outcomeId) ?? market.outcomes[0];
  useEffect(() => {
    function onTail(event: Event) {
      const detail = (event as CustomEvent<{ marketId: string; outcome: number; amount?: number; entry?: number }>).detail;
      if (!detail || detail.marketId !== market.id) return;
      const next = market.outcomes[detail.outcome];
      if (next) onOutcome?.(next.id);
      if (detail.amount) setAmount(String(detail.amount));
      if (detail.entry != null) {
        const current = (next?.price ?? 0) / 100;
        if (Math.abs(current - detail.entry) > 0.1) {
          const cents = Math.round((current - detail.entry) * 100);
          toast(`Price moved ${cents > 0 ? "+" : ""}${cents}¢ since this call`);
        }
      }
    }
    window.addEventListener("polysium:ticket", onTail);
    return () => window.removeEventListener("polysium:ticket", onTail);
  }, [market, onOutcome]);
  const index = Math.max(0, market.outcomes.findIndex((item) => item.id === outcome?.id)) as 0 | 1;
  const parsed = parseTradeAmount(amount);
  const held = positions.find((row) => row.marketId === market.id && row.outcome === index)?.shares ?? 0;
  const price = outcome?.price ?? 0;
  const units = parsed.ok ? Number(parsed.units) / 1e6 : 0;
  const overBalance = tab === "buy" && parsed.ok && units > cash + 1e-9;
  const overShares = tab === "sell" && parsed.ok && units > held + 1e-9;
  const amountMessage = !parsed.ok ? parsed.message : overBalance ? "Insufficient balance." : overShares ? "Not enough shares." : null;

  let quoteLine = "Enter an amount to see the quote.";
  if (parsed.ok && price > 0 && price < 100) {
    const px = price / 100;
    if (tab === "buy") {
      const shares = units / px;
      quoteLine = `${shares.toFixed(2)} shares · avg ${px.toFixed(3)} ${COLLATERAL_SYMBOL} · fee 0 · max payout ${shares.toFixed(2)}`;
    } else {
      quoteLine = `You receive ${(units * px).toFixed(2)} ${COLLATERAL_SYMBOL} · fee 0`;
    }
  }

  function submit() {
    if (!entered) {
      enter();
      return;
    }
    if (!parsed.ok || overBalance || overShares || !outcome) return;
    const error = tab === "buy" ? buy(market.id, index, price, units) : sell(market.id, index, price, units);
    if (error) {
      toast.error(error);
      return;
    }
    if (tab === "buy" && outcome) {
      toast.success(`Bought ${Math.round(units)} ${outcome.name} · Add a call?`, {
        action: { label: "Call", onClick: () => window.dispatchEvent(new Event("polysium:compose")) },
      });
      const tailId = new URLSearchParams(window.location.search).get("tail");
      if (tailId) socialSource().tail(tailId, units);
    } else {
      toast.success("Sold");
    }
  }

  const label = !entered ? "Continue in demo" : tab === "buy" ? "Buy" : "Sell";

  return (
    <aside className="rounded-2xl border border-line bg-surface p-4 lg:sticky lg:top-24">
      <div className="mb-3 flex gap-3 text-sm">
        <button className={`font-semibold ${tab === "buy" ? "text-fg" : "text-muted"}`} onClick={() => setTab("buy")}>
          Buy
        </button>
        <button className={`font-semibold ${tab === "sell" ? "text-fg" : "text-muted"}`} onClick={() => setTab("sell")}>
          Sell
        </button>
        <span className="ml-auto text-xs text-faint">Fee 0</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {market.outcomes.map((item) => (
          <button
            key={item.id}
            onClick={() => onOutcome?.(item.id)}
            className={`btn-chip h-11 text-sm font-semibold ${item.id === outcome?.id ? (index === 0 || item.name === "Yes" || item.name === "Up" ? "bg-yes text-yes-fg" : "bg-no text-no-fg") : "bg-surface-2 text-muted"}`}
          >
            {item.name} {item.price < 10 ? item.price.toFixed(1) : Math.round(item.price)}¢
          </button>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted">{tab === "buy" ? `Spend ${COLLATERAL_SYMBOL}` : "Shares to sell"}</p>
      <input
        inputMode="decimal"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        aria-label="Amount"
        className="mt-1 h-12 w-full bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
      />
      <p className={`text-right text-xs ${amountMessage ? "text-down" : "text-faint"}`}>
        {amountMessage ?? `You hold ${held.toFixed(2)} · ${cash.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${COLLATERAL_SYMBOL} available`}
      </p>
      <p className="mt-2 text-right text-xs text-muted">{quoteLine}</p>
      <div className="mt-3 flex gap-2">
        {chips.map((chip) => (
          <button
            key={chip}
            onClick={() => setAmount(String((Number(amount) || 0) + chip))}
            className="btn-chip h-8 flex-1 bg-surface-2 text-xs font-semibold text-muted"
          >
            +{chip}
          </button>
        ))}
      </div>
      <button
        disabled={entered && Boolean(amountMessage)}
        onClick={submit}
        className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink disabled:opacity-50"
      >
        {entered ? "Trade" : label}
      </button>
    </aside>
  );
}
