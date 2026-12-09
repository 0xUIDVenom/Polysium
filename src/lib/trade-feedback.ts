import { averageQuote, formatUnitsTrim, formatUsd } from "./trade-format.ts";

export type TradeFill = {
  kind: "buy" | "sell" | "redeem";
  outcome: string;
  shares: bigint;
  quote: bigint;
  symbol?: string;
};

export function tradeSuccessCopy(fill: TradeFill): { title: string; detail: string } {
  const outcome = fill.outcome.trim() || "outcome";
  const shares = formatUnitsTrim(fill.shares, 6);
  const money = formatUsd(fill.quote);
  const symbol = fill.symbol?.trim() || "USDC";
  if (fill.kind === "buy") {
    return {
      title: `Bought ${shares} ${outcome} shares for ${money}`,
      detail: `Avg ${averageQuote(fill.quote, fill.shares)} ${symbol}`,
    };
  }
  if (fill.kind === "sell") {
    return {
      title: `Sold ${shares} ${outcome} shares for ${money}`,
      detail: `Avg ${averageQuote(fill.quote, fill.shares)} ${symbol}`,
    };
  }
  return {
    title: `Redeemed ${shares} ${outcome} shares for ${money}`,
    detail: "Paid into your wallet",
  };
}

/**
 * Receipt status decides success. The refresh runs only after that, and a throw
 * there cannot change the success value.
 */
export async function settleTrade<T>(
  status: "success" | "reverted",
  onSuccess: () => T,
  refresh: () => Promise<unknown>,
): Promise<{ ok: true; value: T; refreshError: unknown | null } | { ok: false }> {
  if (status !== "success") return { ok: false };
  const value = onSuccess();
  let refreshError: unknown | null = null;
  try {
    await refresh();
  } catch (err) {
    refreshError = err;
  }
  return { ok: true, value, refreshError };
}
