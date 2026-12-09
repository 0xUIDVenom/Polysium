/** Exchange quote math. Matches `MulDiv.mulDivUp` and `PolysiumExchange.quoteBuy`. */

export function mulDivUp(a: bigint, b: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error("div0");
  const prod = a * b;
  const floor = prod / denominator;
  return prod % denominator > 0n ? floor + 1n : floor;
}

/** Shares minted by spending `investment` quote on `outcome`. Null when the pool cannot fill it. */
export function quoteBuyFromReserves(reserves: readonly bigint[], outcome: number, investment: bigint): bigint | null {
  if (investment <= 0n || outcome < 0 || outcome >= reserves.length) return null;
  const start = reserves[outcome];
  if (start == null || start <= 0n) return null;
  let ending = start;
  for (let j = 0; j < reserves.length; j++) {
    if (j === outcome) continue;
    const reserve = reserves[j];
    if (reserve == null || reserve <= 0n) return null;
    ending = mulDivUp(ending, reserve, reserve + investment);
  }
  const sum = start + investment;
  if (sum <= ending) return null;
  return sum - ending;
}

/** How far the average fill is from the spot price, rounded to 0.1%. */
export function impactPercent(investment: bigint, shares: bigint, spotWad: bigint): string | null {
  if (investment <= 0n || shares <= 0n || spotWad <= 0n) return null;
  const avgWad = (investment * 10n ** 18n) / shares;
  const delta = avgWad >= spotWad ? avgWad - spotWad : spotWad - avgWad;
  const bps = (delta * 10_000n) / spotWad;
  const tenths = (bps + 5n) / 10n;
  const whole = tenths / 10n;
  const frac = tenths % 10n;
  return frac === 0n ? `${whole.toString()}%` : `${whole.toString()}.${frac.toString()}%`;
}

export function buyQuoteLine(input: { shares: bigint; investment: bigint; spotWad?: bigint | null; symbol: string }): string {
  const avgMilli = input.shares <= 0n ? 0n : (input.investment * 1000n) / input.shares;
  const avg = `${(avgMilli / 1000n).toString()}.${(avgMilli % 1000n).toString().padStart(3, "0")}`;
  const sharesText = formatShares(input.shares);
  const impact = input.spotWad != null ? impactPercent(input.investment, input.shares, input.spotWad) : null;
  return `${sharesText} shares · avg ${avg} ${input.symbol}${impact ? ` · impact ${impact}` : ""}`;
}

function formatShares(units: bigint): string {
  const scale = 1_000_000n;
  const whole = units / scale;
  const frac = (units % scale).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole.toString()}.${frac}` : whole.toString();
}
