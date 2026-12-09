/** Hookless Uniswap v4 native HYPE/USDC pool on Elysium, verified at block 20,633,501. */
export const SWAP_USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65" as const;
export const SWAP_ROUTER = "0xA13f7611115752DEB2B13813BDDE16A5073e4b45" as const;
export const SWAP_QUOTER = "0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5" as const;
export const SWAP_POOL_MANAGER = "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1" as const;
export const SWAP_POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc" as const;
export const SWAP_POOL_FEE = 3000;
export const SWAP_TICK_SPACING = 60;
export const DEFAULT_SWAP_FEE_BPS = 30n;
export const MAX_SWAP_FEE_BPS = 100n;
/** Reference size for the spot price. Small against a pool of about $25–30k. */
export const SPOT_HYPE = 1_000_000_000_000_000n;
export const HELPER_STORE = "polysium.hype-swap.v1";
export const RESERVE_STORE = "polysium.fee-reserve.v1";
export const SAFE_STORE = "polysium.hype-swap-owner.v1";

const ZERO = "0x0000000000000000000000000000000000000000" as const;

const poolKeyComponents = [
  { name: "currency0", type: "address" },
  { name: "currency1", type: "address" },
  { name: "fee", type: "uint24" },
  { name: "tickSpacing", type: "int24" },
  { name: "hooks", type: "address" },
] as const;

const quoteParams = {
  name: "params",
  type: "tuple",
  components: [
    { name: "poolKey", type: "tuple", components: poolKeyComponents },
    { name: "zeroForOne", type: "bool" },
    { name: "exactAmount", type: "uint128" },
    { name: "hookData", type: "bytes" },
  ],
} as const;

const quoteOutputs = [
  { name: "amount", type: "uint256" },
  { name: "gasEstimate", type: "uint256" },
] as const;

/** The onchain quoter is nonpayable. `view` lets the client eth_call it. */
export const quoterAbi = [
  {
    type: "function",
    name: "quoteExactOutputSingle",
    stateMutability: "view",
    inputs: [quoteParams],
    outputs: quoteOutputs,
  },
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "view",
    inputs: [quoteParams],
    outputs: quoteOutputs,
  },
] as const;

export const hypeSwapAbi = [
  {
    type: "function",
    name: "feeBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
  {
    type: "function",
    name: "swap",
    stateMutability: "payable",
    inputs: [
      { name: "minUsdcOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "net", type: "uint256" }],
  },
] as const;

export const poolKey = {
  currency0: ZERO,
  currency1: SWAP_USDC,
  fee: SWAP_POOL_FEE,
  tickSpacing: SWAP_TICK_SPACING,
  hooks: ZERO,
} as const;

/** USDC the pool must return so `investment` is left after `feeBps`. */
export function grossForInvestment(investment: bigint, feeBps: bigint): bigint {
  if (feeBps >= 10_000n) throw new Error("fee");
  const keep = 10_000n - feeBps;
  let gross = (investment * 10_000n + keep - 1n) / keep;
  while (gross - (gross * feeBps) / 10_000n < investment) gross += 1n;
  return gross;
}

export function feeOf(amount: bigint, feeBps: bigint): bigint {
  return (amount * feeBps) / 10_000n;
}

/** HYPE buffer. Default 0.5%. Blank or invalid input falls back to 0.5%. Capped at 10%. */
export function hypeSlippageBps(raw: string): bigint {
  const parsed = Number(raw);
  const pct = Number.isFinite(parsed) && parsed > 0 ? Math.min(10, parsed) : 0.5;
  return BigInt(Math.round(pct * 100));
}

export function hypeSlippageWarns(raw: string): boolean {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 2;
}

/** HYPE to send: the exact-output quote, inflated by slippage, rounded up. */
export function maxHypeIn(quotedHype: bigint, rawSlippage: string): bigint {
  const bps = hypeSlippageBps(rawSlippage);
  return (quotedHype * (10_000n + bps) + 9_999n) / 10_000n;
}

/**
 * Price impact in bips of the spot price. `spotOut` is the USDC a small `spotIn` of HYPE buys.
 * `execOut` / `execIn` is the trade. Returns null when a quote is missing.
 */
export function priceImpactBps(spotIn: bigint, spotOut: bigint, execIn: bigint, execOut: bigint): bigint | null {
  if (spotIn <= 0n || spotOut <= 0n || execIn <= 0n || execOut <= 0n) return null;
  const mid = spotOut * execIn;
  const exec = execOut * spotIn;
  if (exec >= mid) return 0n;
  return ((mid - exec) * 10_000n) / mid;
}

export function impactWarns(bps: bigint): boolean {
  return bps > 100n;
}

export function readStoredAddress(key: string): `0x${string}` | "" {
  if (typeof localStorage === "undefined") return "";
  const value = localStorage.getItem(key) ?? "";
  return /^0x[a-fA-F0-9]{40}$/.test(value) ? (value as `0x${string}`) : "";
}
