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
