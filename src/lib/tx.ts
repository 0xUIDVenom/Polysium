import { BaseError } from "viem";
import { activeChain } from "@/lib/chains";

const LABELS: Record<string, string> = {
  Closed: "Trading is closed for this market.",
  PausedMarket: "Buying and splitting are paused.",
  BadStatus: "This market is not open for that action.",
  Slippage: "The price moved. Try again.",
  CapExceeded: "That amount is over the cap.",
  TooEarly: "It is too early to settle this market.",
  Depth: "The pool does not have that much liquidity.",
  NothingToRedeem: "There is nothing to redeem.",
  NotResolver: "Only the resolver can do that.",
  NotOwner: "Only the owner can do that.",
  FeeTooHigh: "That fee is above the launch limit.",
  SeedTooSmall: "The seed is too small.",
  BadOutcome: "That outcome does not exist.",
  BadPrice: "That trade would move a price outside 1¢–99¢.",
  OrderTooSmall: "Minimum order is 1.",
  BadQuote: "The collateral token must use 6 decimals.",
  ZeroAddress: "A required address is missing.",
};

export function txUrl(hash: string) {
  return `${activeChain.blockExplorers.default.url}/tx/${hash}`;
}

export function explainTxError(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((item) => (item as { name?: string }).name === "ContractFunctionRevertedError") as
      | (BaseError & { data?: { errorName?: string } })
      | null;
    const name = revert?.data?.errorName;
    if (name && LABELS[name]) return LABELS[name];
    const short = err.shortMessage ?? err.message;
    if (/allowance/i.test(short)) return "Approve the collateral, then try the buy again.";
    if (/user rejected|user denied|rejected the request/i.test(short)) return "Request rejected in the wallet.";
    const cleaned = short.replace(/\s*Request Arguments:[\s\S]*$/, "").trim();
    if (/allowance/i.test(cleaned)) return "Approve the collateral, then try the buy again.";
    return cleaned || "Transaction failed.";
  }
  if (err instanceof Error && err.message) {
    if (/allowance/i.test(err.message)) return "Approve the collateral, then try the buy again.";
    if (/user rejected|user denied/i.test(err.message)) return "Request rejected in the wallet.";
    return err.message.replace(/\s*Request Arguments:[\s\S]*$/, "").replace(/allowance/gi, "approval").slice(0, 180);
  }
  return "Transaction failed.";
}

/** Positive decimal with at most 6 places. Matches the onchain minimum of 1 quote unit. */
export function parseTradeAmount(raw: string): { ok: true; units: bigint } | { ok: false; message: string } {
  const text = raw.trim();
  if (!text) return { ok: false, message: "Enter an amount." };
  if (text.startsWith("-")) return { ok: false, message: "Enter a positive amount." };
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(text)) {
    return { ok: false, message: "Enter a positive amount with up to 6 decimals." };
  }
  const [whole, frac = ""] = text.split(".");
  const units = BigInt(whole) * 1_000_000n + BigInt((frac + "000000").slice(0, 6));
  if (units < 1_000_000n) return { ok: false, message: "Minimum order is 1." };
  return { ok: true, units };
}
