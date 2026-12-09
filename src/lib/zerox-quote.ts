/**
 * Reads documented 0x Swap API and Cross-Chain API fields.
 * Missing liquidity becomes "unavailable". Amounts are never filled in locally.
 */
import { formatUnits } from "viem";
import { isAllowanceHolder, isOfficialEntrypoint } from "./zerox-allowlist.ts";
import { screenQuote, type ImpactBand } from "./zerox-guard.ts";
import { ELYSIUM_USDC, NATIVE_TOKEN } from "./zerox-proxy.ts";

const MAX_UINT256 = (1n << 256n) - 1n;
const ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const HEX_DATA = /^0x(?:[a-fA-F0-9]{2})+$/;
const UNITS = /^(?:0|[1-9]\d*)$/;

const UNAVAILABLE_NAMES = new Set([
  "TOKEN_NOT_SUPPORTED",
  "BUY_TOKEN_NOT_AUTHORIZED_FOR_TRADE",
  "SELL_TOKEN_NOT_AUTHORIZED_FOR_TRADE",
]);

const STATUS_VALUES = new Set([
  "origin_tx_pending",
  "origin_tx_succeeded",
  "origin_tx_confirmed",
  "origin_tx_reverted",
  "bridge_pending",
  "bridge_filled",
  "bridge_failed",
  "unknown",
]);

export type FeeView = { label: string; amount: string; token: string };

export type QuoteView = {
  buyAmount: string;
  minBuyAmount: string | null;
  sellAmount: string;
  buyToken: string;
  fees: FeeView[];
  networkFeeWei: string | null;
  etaSeconds: number | null;
  sameChain: boolean;
};

export type EvmCall = {
  to: `0x${string}`;
  data: `0x${string}`;
  value: bigint;
  gas?: bigint;
  gasPrice?: bigint;
};

export type AllowanceIssue = { actual: string; spender: string };

export type ExecutableQuote = {
  view: QuoteView;
  call: EvmCall;
  allowance: AllowanceIssue | null;
  allowanceTarget: string | null;
  quoteId: string | null;
  impactBps: number | null;
  impact: ImpactBand;
};

export type QuoteWallet = {
  chainId: number;
  address: `0x${string}`;
  sellToken: `0x${string}`;
  sellDecimals: number;
  stablePair: boolean;
};

export type QuoteRead =
  | {
      kind: "quote";
      view: QuoteView;
      allowance: AllowanceIssue | null;
      allowanceTarget: string | null;
    }
  | { kind: "executable"; quote: ExecutableQuote }
  | { kind: "unavailable" }
  | { kind: "missing-key" }
  | { kind: "error"; message: string };

type Mode = "swap" | "cross";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function units(value: unknown): string | null {
  return typeof value === "string" && UNITS.test(value) ? value : null;
}

function errorMessage(body: unknown, fallback: string): string {
  const row = record(body);
  const message = text(row?.message) ?? text(row?.error);
  return (message ?? fallback).slice(0, 240);
}

function unavailableText(body: unknown): boolean {
  const row = record(body);
  const parts: string[] = [];
  const message = text(row?.message);
  if (message) parts.push(message);
  const data = record(row?.data);
  const details = data?.details;
  if (Array.isArray(details)) {
    for (const item of details) {
      const detail = record(item);
      const reason = text(detail?.reason);
      const field = text(detail?.field);
      if (reason) parts.push(reason);
      if (field) parts.push(field);
    }
  }
  return /not supported|unsupported|no route|route not|liquidity unavailable|cannot find/i.test(
    parts.join(" "),
  );
}

export function classifyZeroExFailure(status: number, body: unknown): QuoteRead | null {
  const row = record(body);
  if (status === 503 && /ZEROX_API_KEY/.test(text(row?.error) ?? ""))
    return { kind: "missing-key" };
  if (row?.liquidityAvailable === false) return { kind: "unavailable" };
  if (Array.isArray(row?.quotes) && row.quotes.length === 0) return { kind: "unavailable" };
  const name = text(row?.name) ?? "";
  if (UNAVAILABLE_NAMES.has(name)) return { kind: "unavailable" };
  if (unavailableText(body)) return { kind: "unavailable" };
  if (status >= 400) return { kind: "error", message: errorMessage(body, "0x returned an error.") };
  return null;
}

function feeView(value: unknown, label: string): FeeView | null {
  const row = record(value);
  if (!row) return null;
  const amount = units(row.amount);
  const token = text(row.token);
  if (!amount || !token) return null;
  return { label, amount, token };
}

function feesFrom(value: unknown, labels: [string, string][]): FeeView[] {
  const row = record(value);
  if (!row) return [];
  const out: FeeView[] = [];
  for (const [key, label] of labels) {
    const fee = feeView(row[key], label);
    if (fee && fee.amount !== "0") out.push(fee);
  }
  return out;
}

function allowanceOf(value: unknown): AllowanceIssue | null {
  const row = record(value);
  if (!row) return null;
  const allowance = record(row.allowance);
  if (!allowance) return null;
  const actual = units(allowance.actual);
  const spender = text(allowance.spender);
  if (!actual || !spender || !ADDRESS.test(spender)) return null;
  return { actual, spender };
}

function targetOf(value: unknown): string | null {
  const target = text(value);
  return target && ADDRESS.test(target) ? target : null;
}

function callOf(value: unknown): EvmCall | "bad" | null {
  const row = record(value);
  if (!row) return null;
  const to = text(row.to);
  const data = text(row.data);
  const valueWei = units(row.value);
  if (!to || !data || valueWei == null || !ADDRESS.test(to) || !HEX_DATA.test(data)) return "bad";
  if (to.toLowerCase() === "0x0000000000000000000000000000000000000000") return "bad";
  const call: EvmCall = {
    to: to as `0x${string}`,
    data: data as `0x${string}`,
    value: BigInt(valueWei),
  };
  const gas = units(row.gas);
  const gasPrice = units(row.gasPrice);
  if (gas && gas !== "0") call.gas = BigInt(gas);
  if (gasPrice && gasPrice !== "0") call.gasPrice = BigInt(gasPrice);
  return call;
}

const SWAP_FEES: [string, string][] = [
  ["integratorFee", "Integrator fee"],
  ["zeroExFee", "0x fee"],
  ["gasFee", "Gas fee"],
];

const CROSS_FEES: [string, string][] = [
  ["integratorFee", "Integrator fee"],
  ["zeroExFee", "0x fee"],
  ["bridgeNativeFee", "Bridge fee"],
  ["providerAppFee", "Provider fee"],
];

function swapView(body: Record<string, unknown>): QuoteRead {
  if (text(body.buyToken)?.toLowerCase() !== ELYSIUM_USDC.toLowerCase())
    return { kind: "unavailable" };
  const buyAmount = units(body.buyAmount);
  const sellAmount = units(body.sellAmount);
  if (!buyAmount || !sellAmount)
    return { kind: "error", message: "Quote response was missing buyAmount or sellAmount." };
  const network = units(body.totalNetworkFee);
  return {
    kind: "quote",
    allowance: allowanceOf(body.issues),
    allowanceTarget: targetOf(body.allowanceTarget),
    view: {
      buyAmount,
      minBuyAmount: units(body.minBuyAmount),
      sellAmount,
      buyToken: ELYSIUM_USDC,
      fees: feesFrom(body.fees, SWAP_FEES),
      networkFeeWei: network,
      etaSeconds: null,
      sameChain: true,
    },
  };
}

function crossView(body: Record<string, unknown>): QuoteRead {
  if (text(body.buyToken)?.toLowerCase() !== ELYSIUM_USDC.toLowerCase())
    return { kind: "unavailable" };
  const quotes = body.quotes;
  if (!Array.isArray(quotes) || quotes.length === 0) return { kind: "unavailable" };
  const quote = record(quotes[0]);
  if (!quote) return { kind: "unavailable" };
  const buyAmount = units(quote.buyAmount);
  const sellAmount = units(quote.sellAmount);
  if (!buyAmount || !sellAmount)
    return { kind: "error", message: "Quote response was missing buyAmount or sellAmount." };
  const gasCosts = record(quote.gasCosts);
  const network = gasCosts?.chainType === "evm" ? units(gasCosts.totalNetworkFee) : null;
  const eta = quote.estimatedTimeSeconds;
  return {
    kind: "quote",
    allowance: allowanceOf(quote.issues) ?? allowanceOf(body.issues),
    allowanceTarget: targetOf(body.allowanceTarget),
    view: {
      buyAmount,
      minBuyAmount: units(quote.minBuyAmount),
      sellAmount,
      buyToken: ELYSIUM_USDC,
      fees: feesFrom(quote.fees, CROSS_FEES),
      networkFeeWei: network,
      etaSeconds: typeof eta === "number" && Number.isFinite(eta) && eta >= 0 ? eta : null,
      sameChain: false,
    },
  };
}

export function readQuote(status: number, body: unknown, mode: Mode): QuoteRead {
  const failed = classifyZeroExFailure(status, body);
  if (failed) return failed;
  const row = record(body);
  if (!row) return { kind: "error", message: "0x returned a non-JSON response." };
  if (row.liquidityAvailable !== true)
    return { kind: "error", message: "Quote response was missing liquidityAvailable." };
  return mode === "swap" ? swapView(row) : crossView(row);
}

export function readExecutable(
  status: number,
  body: unknown,
  mode: Mode,
  wallet?: QuoteWallet,
): QuoteRead {
  const preview = readQuote(status, body, mode);
  if (preview.kind !== "quote") return preview;
  const row = record(body);
  if (!row) return { kind: "error", message: "0x returned a non-JSON response." };
  let call: EvmCall | "bad" | null = null;
  let quoteId: string | null = null;
  if (mode === "swap") {
    call = callOf(record(row.transaction));
  } else {
    const first = record(Array.isArray(row.quotes) ? row.quotes[0] : null);
    const tx = record(first?.transaction);
    if (tx && tx.chainType !== "evm") return { kind: "unavailable" };
    call = callOf(record(tx?.details));
    quoteId = text(first?.quoteId);
  }
  if (call === "bad" || !call)
    return { kind: "error", message: "Firm quote did not include an EVM transaction." };
  if (!isOfficialEntrypoint(call.to)) {
    return { kind: "error", message: "Quote transaction target is not an official 0x contract." };
  }
  if (!wallet) {
    return { kind: "error", message: "Quote was not checked against a wallet." };
  }
  const needsSpender =
    preview.allowance != null &&
    UNITS.test(preview.allowance.actual) &&
    BigInt(preview.allowance.actual) < BigInt(preview.view.sellAmount);
  const screened = screenQuote({
    chainId: wallet.chainId,
    to: call.to,
    data: call.data,
    value: call.value,
    sellToken: wallet.sellToken,
    sellAmount: BigInt(preview.view.sellAmount),
    buyAmount: BigInt(preview.view.buyAmount),
    minBuyAmount: preview.view.minBuyAmount == null ? null : BigInt(preview.view.minBuyAmount),
    user: wallet.address,
    mode,
    stablePair: wallet.stablePair,
    spender: needsSpender ? preview.allowance?.spender ?? preview.allowanceTarget : null,
  });
  if (!screened.ok) return { kind: "error", message: screened.error };
  return {
    kind: "executable",
    quote: {
      view: preview.view,
      call,
      allowance: preview.allowance,
      allowanceTarget: preview.allowanceTarget,
      quoteId,
      impactBps: screened.impactBps,
      impact: screened.impact,
    },
  };
}

export function exactApproval(input: {
  sellAmount: string;
  allowance: AllowanceIssue | null;
  allowanceTarget: string | null;
}):
  | { kind: "skip" }
  | { kind: "approve"; spender: `0x${string}`; amount: bigint }
  | { kind: "invalid"; message: string } {
  if (!UNITS.test(input.sellAmount) || input.sellAmount === "0") {
    return { kind: "invalid", message: "Quote sell amount is not a positive integer." };
  }
  const amount = BigInt(input.sellAmount);
  if (amount >= MAX_UINT256)
    return { kind: "invalid", message: "Quote sell amount is too large to approve." };
  if (!input.allowance) return { kind: "skip" };
  const spender = ADDRESS.test(input.allowance.spender)
    ? input.allowance.spender
    : input.allowanceTarget && ADDRESS.test(input.allowanceTarget)
      ? input.allowanceTarget
      : "";
  if (
    !ADDRESS.test(spender) ||
    spender.toLowerCase() === "0x0000000000000000000000000000000000000000"
  ) {
    return { kind: "invalid", message: "Quote did not include an allowance spender." };
  }
  if (!isAllowanceHolder(spender)) {
    return { kind: "invalid", message: "Refusing an allowance spender that is not the 0x AllowanceHolder." };
  }
  if (!UNITS.test(input.allowance.actual))
    return { kind: "invalid", message: "Quote allowance balance was not a base-unit amount." };
  if (BigInt(input.allowance.actual) >= amount) return { kind: "skip" };
  return { kind: "approve", spender: spender as `0x${string}`, amount };
}

export function formatBaseUnits(amount: string, decimals: number | null): string {
  if (decimals == null || !UNITS.test(amount)) return `${amount} base units`;
  const [whole, frac = ""] = formatUnits(BigInt(amount), decimals).split(".");
  if (!frac) return whole ?? "0";
  const cut = frac.slice(0, 6).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : (whole ?? "0");
}

export function decimalsHint(
  token: string,
  sellToken: string,
  sellDecimals: number,
  stables: readonly string[],
): number | null {
  const lower = token.toLowerCase();
  if (lower === NATIVE_TOKEN.toLowerCase()) return 18;
  if (lower === sellToken.toLowerCase()) return sellDecimals;
  if (lower === ELYSIUM_USDC.toLowerCase()) return 6;
  if (stables.some((item) => item.toLowerCase() === lower)) return 6;
  return null;
}

export function formatEta(seconds: number | null): string | null {
  if (seconds == null) return null;
  if (seconds < 90) return `About ${Math.max(1, Math.round(seconds))} seconds`;
  return `About ${Math.round(seconds / 60)} minutes`;
}

export type StatusTx = {
  chainId: number;
  chain: string;
  txHash: string | null;
  timestamp: number | null;
};

export function readStatus(
  status: number,
  body: unknown,
):
  | { kind: "pending"; message: string }
  | {
      kind: "status";
      status: string;
      terminal: "filled" | "failed" | "pending";
      failureReason: string | null;
      transactions: StatusTx[];
    }
  | { kind: "error"; message: string } {
  const row = record(body);
  const name = text(row?.name) ?? "";
  if (status === 404 && (name === "TRANSACTION_NOT_FOUND" || name === "BRIDGE_UNKNOWN")) {
    return { kind: "pending", message: "Status is not indexed yet." };
  }
  if (status >= 400)
    return { kind: "error", message: errorMessage(body, "Status request failed.") };
  const value = text(row?.status);
  if (!value || !STATUS_VALUES.has(value))
    return { kind: "error", message: "Status response did not include a known status." };
  const failure = record(row?.failure);
  const transactions: StatusTx[] = [];
  if (Array.isArray(row?.transactions)) {
    for (const item of row.transactions) {
      const tx = record(item);
      const chainId = typeof tx?.chainId === "number" ? tx.chainId : Number(tx?.chainId);
      const chain = text(tx?.chain) ?? "";
      const txHash = text(tx?.txHash);
      const timestamp = typeof tx?.timestamp === "number" ? tx.timestamp : null;
      if (!Number.isFinite(chainId) || !chain) continue;
      transactions.push({ chainId, chain, txHash, timestamp });
    }
  }
  const terminal =
    value === "bridge_filled"
      ? "filled"
      : value === "bridge_failed" || value === "origin_tx_reverted"
        ? "failed"
        : "pending";
  return {
    kind: "status",
    status: value,
    terminal,
    failureReason: text(failure?.reason),
    transactions,
  };
}

export function elysiumListed(body: unknown): boolean | null {
  const chains = record(body)?.chains;
  if (!Array.isArray(chains)) return null;
  return chains.some((item) => {
    const id = record(item)?.chainId;
    return Number(id) === 99901;
  });
}

export const STATUS_LABELS: Record<string, string> = {
  origin_tx_pending: "Origin transaction pending",
  origin_tx_succeeded: "Origin transaction succeeded",
  origin_tx_confirmed: "Origin transaction confirmed",
  origin_tx_reverted: "Origin transaction reverted",
  bridge_pending: "Bridge pending",
  bridge_filled: "Bridge filled",
  bridge_failed: "Bridge failed",
  unknown: "Status unknown",
};
