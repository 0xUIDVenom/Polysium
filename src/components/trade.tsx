import type { Market } from "@/lib/markets";
import { ChainTicket } from "@/components/chain-ticket";
import { DemoTicket } from "@/components/demo-ticket";
import { demoMode } from "@/lib/demo";

export function TradeTicket({
  market,
  outcomeId,
  onOutcome,
}: {
  market: Market;
  outcomeId?: string;
  side?: "yes" | "no" | "long" | "short";
  onOutcome?: (id: string) => void;
  onSide?: (side: "yes" | "no" | "long" | "short") => void;
}) {
  if (demoMode) {
    return <DemoTicket market={market} outcomeId={outcomeId} onOutcome={onOutcome} />;
  }
  if (market.onchainId == null) {
    return (
      <aside className="rounded-2xl border border-line bg-surface p-4">
        <p className="text-sm text-muted">This market is not on the exchange.</p>
      </aside>
    );
  }
  return <ChainTicket market={market} outcomeId={outcomeId} onOutcome={onOutcome} />;
}
