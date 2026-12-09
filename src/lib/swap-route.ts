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
export const HELPER_STORE = "polysium.swap-helper.v1";
export const RESERVE_STORE = "polysium.fee-reserve.v1";

const ZERO = "0x0000000000000000000000000000000000000000" as const;

/** The onchain quoter is nonpayable. `view` lets the client eth_call it. */
export const quoterAbi = [
  {
    type: "function",
    name: "quoteExactOutputSingle",
    stateMutability: "view",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountIn", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export const swapAndBuyAbi = [
  {
    type: "function",
    name: "feeBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
  {
    type: "function",
    name: "swapAndBuy",
    stateMutability: "payable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "outcome", type: "uint8" },
      { name: "minUsdcOut", type: "uint256" },
      { name: "investment", type: "uint256" },
      { name: "minShares", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [],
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

/** Same 0.5% to 10% clamp as the trade ticket, default 3%. */
export function slippageBps(raw: string): bigint {
  const parsed = Number(raw);
  const pct = Number.isFinite(parsed) ? Math.min(10, Math.max(0.5, parsed)) : 3;
  return BigInt(Math.round(pct * 100));
}

/** HYPE to send: the exact-output quote, inflated by slippage, rounded up. */
export function maxHypeIn(quotedHype: bigint, rawSlippage: string): bigint {
  const bps = slippageBps(rawSlippage);
  return (quotedHype * (10_000n + bps) + 9_999n) / 10_000n;
}

export function readStoredAddress(key: string): `0x${string}` | "" {
  if (typeof localStorage === "undefined") return "";
  const value = localStorage.getItem(key) ?? "";
  return /^0x[a-fA-F0-9]{40}$/.test(value) ? (value as `0x${string}`) : "";
}
