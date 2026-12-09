/** Quoted amount after slippage. Default 3%, clamped from 0.5% to 10%. */
export function minAfterSlippage(quoted: bigint, raw: string): bigint {
  const parsed = Number(raw);
  const pct = Number.isFinite(parsed) ? Math.min(10, Math.max(0.5, parsed)) : 3;
  const bps = BigInt(Math.round(pct * 100));
  return (quoted * (10_000n - bps)) / 10_000n;
}

/** Buy Yes selects the row. Buy No selects the other outcome. */
export function buyTarget(outcomes: { id: string }[], rowId: string, side: "yes" | "no"): string {
  if (side === "yes") return rowId;
  const opposite = outcomes.find((outcome) => outcome.id !== rowId);
  return opposite?.id ?? rowId;
}

export type PricedOutcome = { id: string; name: string; price: number };

/**
 * Yes is the Yes outcome's price. No is the No outcome's price.
 * A No row must not label its own price as Yes.
 * Multi-outcome rows still price Yes as that outcome and No as the complement.
 */
export function sideQuotes(outcomes: PricedOutcome[], row: PricedOutcome) {
  const yes = outcomes.find((outcome) => outcome.name.trim().toLowerCase() === "yes");
  const no = outcomes.find((outcome) => outcome.name.trim().toLowerCase() === "no");
  if (outcomes.length === 2 && yes && no) {
    return {
      yes: { id: yes.id, label: "Yes", price: yes.price },
      no: { id: no.id, label: "No", price: no.price },
    };
  }
  const other = outcomes.find((outcome) => outcome.id !== row.id);
  return {
    yes: { id: row.id, label: "Yes", price: row.price },
    no: {
      id: other?.id ?? row.id,
      label: "No",
      price: other && outcomes.length === 2 ? other.price : Math.max(0, 100 - row.price),
    },
  };
}

export function canRedeemPosition(input: {
  settled?: boolean;
  voided?: boolean;
  winner?: number;
  outcomeIndex: number;
  shares: bigint;
}): boolean {
  if (input.shares <= 0n) return false;
  if (input.voided) return true;
  return Boolean(input.settled && input.outcomeIndex === input.winner);
}
