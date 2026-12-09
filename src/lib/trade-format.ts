/** Pure formatting for Exchange `Traded` logs. No network, no invented rows. */

export function formatUnitsTrim(units: bigint, decimals = 6): string {
  const neg = units < 0n;
  const value = neg ? -units : units;
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const frac = (value % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  const text = frac ? `${whole.toString()}.${frac}` : whole.toString();
  return neg ? `-${text}` : text;
}

export function formatUsd(units: bigint): string {
  return `$${formatUnitsTrim(units, 6)}`;
}

/** Price wad (1e18 = 1 quote) as cents, rounded to one decimal. */
export function formatCents(priceWad: bigint): string {
  if (priceWad <= 0n) return "0¢";
  const unit = 10_000_000_000_000_000n;
  const tenths = (priceWad * 10n + unit / 2n) / unit;
  const whole = tenths / 10n;
  const frac = tenths % 10n;
  return frac === 0n ? `${whole.toString()}¢` : `${whole.toString()}.${frac.toString()}¢`;
}

export function centsFromFill(quote: bigint, shares: bigint): string {
  if (shares <= 0n || quote < 0n) return "—";
  const wad = (quote * 10n ** 18n) / shares;
  return formatCents(wad);
}

export function averageQuote(quote: bigint, shares: bigint): string {
  if (shares <= 0n) return "0.000";
  const milli = (quote * 1000n) / shares;
  const whole = milli / 1000n;
  const frac = (milli % 1000n).toString().padStart(3, "0");
  return `${whole.toString()}.${frac}`;
}

export function shortWallet(address: string): string {
  const value = address.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) return value || "—";
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function timeAgo(unixSeconds: number, nowSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "—";
  const delta = Math.max(0, Math.floor(nowSeconds - unixSeconds));
  if (delta < 5) return "just now";
  if (delta < 60) return `${delta}s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  return `${Math.floor(delta / 86400)}d ago`;
}

export function outcomeLabel(index: number, names?: readonly string[]): string {
  const named = names?.[index]?.trim();
  if (named) return named;
  if (index === 0) return "Yes";
  if (index === 1) return "No";
  return `Outcome ${index + 1}`;
}

export type TradeRow = {
  id: string;
  wallet: string;
  action: "Bought" | "Sold";
  outcome: string;
  amount: string;
  cents: string;
  time: string;
  tx: string;
  url: string;
  marketId: string;
};

export function formatTradeRow(input: {
  marketId: string;
  trader: string;
  buy: boolean;
  outcome: number;
  outcomeNames?: readonly string[];
  collateral: bigint;
  priceWad: bigint;
  timestamp: number;
  now: number;
  tx: string;
  index: number;
  explorer: string;
}): TradeRow {
  const base = input.explorer.replace(/\/$/, "");
  return {
    id: `${input.tx}-${input.index}`,
    wallet: shortWallet(input.trader),
    action: input.buy ? "Bought" : "Sold",
    outcome: outcomeLabel(input.outcome, input.outcomeNames),
    amount: formatUsd(input.collateral),
    cents: formatCents(input.priceWad),
    time: timeAgo(input.timestamp, input.now),
    tx: input.tx,
    url: `${base}/tx/${input.tx}`,
    marketId: input.marketId,
  };
}

export function mergeOwnTrade<T extends { tx: string }>(rows: readonly T[], own: T | null): T[] {
  if (!own) return [...rows];
  if (rows.some((row) => row.tx.toLowerCase() === own.tx.toLowerCase())) return [...rows];
  return [own, ...rows];
}

function errText(err: unknown): string {
  const details = (err as { details?: string; shortMessage?: string } | null)?.details ?? "";
  const short = (err as { shortMessage?: string } | null)?.shortMessage ?? "";
  const message = err instanceof Error ? err.message : String(err ?? "");
  return `${message} ${short} ${details}`;
}

export function isRangeLimit(err: unknown): boolean {
  return /block range|too many (logs|blocks|results)|query returned more|log limit|response size/i.test(errText(err));
}

/** A quota or rate-limit "exceed" error. Splitting the range would double the calls. */
export function isRateLimit(err: unknown): boolean {
  if (isRangeLimit(err)) return false;
  return /rate limit|too many requests|\b429\b|compute units|quota|exceed/i.test(errText(err));
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fetch logs in windows. A rate-limit exceed backs off and retries once. A block-range limit splits. */
export async function readBlockRange<T>(
  from: bigint,
  to: bigint,
  fetchRange: (from: bigint, to: bigint) => Promise<T[]>,
  maxSpan: bigint,
  backoffMs = 400,
): Promise<T[]> {
  if (to < from || maxSpan < 1n) return [];
  const span = to - from + 1n;
  if (span > maxSpan) {
    const mid = from + span / 2n - 1n;
    const left = await readBlockRange(from, mid, fetchRange, maxSpan, backoffMs);
    const right = await readBlockRange(mid + 1n, to, fetchRange, maxSpan, backoffMs);
    return [...left, ...right];
  }
  try {
    return await fetchRange(from, to);
  } catch (err) {
    if (isRateLimit(err)) {
      await wait(backoffMs);
      return fetchRange(from, to);
    }
    if (span <= 1n || !isRangeLimit(err)) throw err;
    const mid = from + span / 2n - 1n;
    const left = await readBlockRange(from, mid, fetchRange, maxSpan, backoffMs);
    const right = await readBlockRange(mid + 1n, to, fetchRange, maxSpan, backoffMs);
    return [...left, ...right];
  }
}
