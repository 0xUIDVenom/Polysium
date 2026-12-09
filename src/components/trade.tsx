import type { Market } from "@/lib/markets";
import { ChainTicket } from "@/components/chain-ticket";
import { LaunchMarks } from "@/components/launch-status";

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
  return (
    <div className="space-y-3">
      <LaunchMarks />
      {market.onchainId == null ? (
        <aside className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-sm text-muted">This market is not on the exchange.</p>
        </aside>
      ) : (
        <ChainTicket market={market} outcomeId={outcomeId} onOutcome={onOutcome} />
      )}
    </div>
  );
}
