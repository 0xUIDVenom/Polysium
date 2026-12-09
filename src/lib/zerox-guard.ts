/**
 * Refuses a 0x transaction that is not one of the pinned contracts, that moves
 * the wrong value, or that pays a recipient other than the connected wallet.
 *
 * Calldata shape, from 0x-settler:
 * AllowanceHolder.exec(address operator, address token, uint256 amount, address target, bytes data)
 * selector 0x2213bc0b
 * https://github.com/0xProject/0x-settler/blob/master/src/allowanceholder/IAllowanceHolder.sol
 *
 * Settler.execute((address recipient, address buyToken, uint256 minAmountOut), bytes[] actions, bytes32)
 * selector 0x1fff991f
 * https://github.com/0xProject/0x-settler/blob/master/src/Settler.sol
 */
import { decodeFunctionData, type Hex } from "viem";
import { ELYSIUM_USDC, NATIVE_TOKEN } from "./zerox-proxy.ts";
import {
  allowanceHolderFor,
  entrypointsFor,
  isAllowanceHolder,
  isOfficialEntrypoint,
  isSettlerTarget,
} from "./zerox-allowlist.ts";

export const USER_SLIPPAGE_BPS = 100;
const WARN_ABOVE_BPS = 300;
const BLOCK_ABOVE_BPS = 1000;
const ZERO = "0x0000000000000000000000000000000000000000";

const execAbi = [
  {
    type: "function",
    name: "exec",
    stateMutability: "payable",
    inputs: [
      { name: "operator", type: "address" },
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "target", type: "address" },
      { name: "data", type: "bytes" },
    ],
    outputs: [{ type: "bytes" }],
  },
] as const;

const executeAbi = [
  {
    type: "function",
    name: "execute",
    stateMutability: "payable",
    inputs: [
      {
        name: "slippage",
        type: "tuple",
        components: [
          { name: "recipient", type: "address" },
          { name: "buyToken", type: "address" },
          { name: "minAmountOut", type: "uint256" },
        ],
      },
      { name: "actions", type: "bytes[]" },
      { name: "zid", type: "bytes32" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

export type ImpactBand = "ok" | "warn" | "block";

export function impactBand(bps: number): ImpactBand {
  if (bps > BLOCK_ABOVE_BPS) return "block";
  if (bps > WARN_ABOVE_BPS) return "warn";
  return "ok";
}

export function slippageFloor(buyAmount: bigint, slippageBps: number): bigint {
  if (slippageBps < 0 || slippageBps > 10_000) return buyAmount;
  return (buyAmount * BigInt(10_000 - slippageBps)) / 10_000n;
}

export function slippageAllows(buyAmount: bigint, minBuyAmount: bigint, slippageBps: number): boolean {
  if (minBuyAmount <= 0n || minBuyAmount > buyAmount) return false;
  return minBuyAmount >= slippageFloor(buyAmount, slippageBps);
}

/** Loss versus 1:1 when both sides are 6-decimal USDC. Null when the pair is not that. */
export function stableImpactBps(
  stablePair: boolean,
  sellAmount: bigint,
  buyAmount: bigint,
): number | null {
  if (!stablePair || sellAmount <= 0n) return null;
  if (buyAmount >= sellAmount) return 0;
  return Number(((sellAmount - buyAmount) * 10_000n) / sellAmount);
}

type Slippage = { recipient: string; buyToken: string; minAmountOut: bigint };

function decodeExecute(data: Hex): Slippage | null {
  try {
    const decoded = decodeFunctionData({ abi: executeAbi, data });
    if (decoded.functionName !== "execute") return null;
    const slippage = decoded.args[0];
    return {
      recipient: slippage.recipient,
      buyToken: slippage.buyToken,
      minAmountOut: slippage.minAmountOut,
    };
  } catch {
    return null;
  }
}

export function screenQuote(input: {
  chainId: number;
  to: string;
  data: string;
  value: bigint;
  sellToken: string;
  sellAmount: bigint;
  buyAmount: bigint;
  minBuyAmount: bigint | null;
  user: string;
  mode: "swap" | "cross";
  stablePair: boolean;
  slippageBps?: number;
  spender: string | null;
}):
  | { ok: true; impactBps: number | null; impact: ImpactBand }
  | { ok: false; error: string } {
  const slippageBps = input.slippageBps ?? USER_SLIPPAGE_BPS;
  if (!isOfficialEntrypoint(input.to) || !entrypointsFor(input.chainId).some((item) => item.toLowerCase() === input.to.toLowerCase())) {
    return { ok: false, error: "Quote transaction target is not an official 0x contract." };
  }
  const native = input.sellToken.toLowerCase() === NATIVE_TOKEN.toLowerCase();
  if (native) {
    if (input.value !== input.sellAmount) {
      return { ok: false, error: "Native sell value must equal the sell amount." };
    }
  } else if (input.value !== 0n) {
    return { ok: false, error: "ERC-20 sell value must be 0." };
  }
  if (input.spender) {
    const holder = allowanceHolderFor(input.chainId);
    if (!holder || input.spender.toLowerCase() !== holder.toLowerCase() || !isAllowanceHolder(input.spender)) {
      return { ok: false, error: "Refusing an allowance spender that is not the 0x AllowanceHolder." };
    }
  }

  let inner: Hex;
  if (input.to.toLowerCase() === allowanceHolderFor(input.chainId)?.toLowerCase()) {
    let decoded: ReturnType<typeof decodeFunctionData<typeof execAbi>>;
    try {
      decoded = decodeFunctionData({ abi: execAbi, data: input.data as Hex });
    } catch {
      return { ok: false, error: "Quote calldata does not match an AllowanceHolder or Settler call." };
    }
    if (decoded.functionName !== "exec") {
      return { ok: false, error: "Quote calldata does not match an AllowanceHolder or Settler call." };
    }
    const [operator, token, amount, target, data] = decoded.args;
    if (!isSettlerTarget(input.chainId, operator) || !isSettlerTarget(input.chainId, target)) {
      return { ok: false, error: "Quote calls a contract that is not the 0x Settler or BridgeSettler for this chain." };
    }
    if (native) {
      const tokenLower = token.toLowerCase();
      if (tokenLower !== ZERO && tokenLower !== NATIVE_TOKEN.toLowerCase()) {
        return { ok: false, error: "Native sell token in the calldata does not match." };
      }
      if (amount !== 0n && amount !== input.sellAmount) {
        return { ok: false, error: "Native sell amount in the calldata does not match." };
      }
    } else if (token.toLowerCase() !== input.sellToken.toLowerCase() || amount !== input.sellAmount) {
      return { ok: false, error: "ERC-20 sell token or amount in the calldata does not match." };
    }
    inner = data;
  } else {
    inner = input.data as Hex;
  }

  const slippage = decodeExecute(inner);
  if (!slippage) {
    return { ok: false, error: "Quote calldata does not match an AllowanceHolder or Settler call." };
  }
  if (slippage.recipient.toLowerCase() !== input.user.toLowerCase()) {
    return { ok: false, error: "Quote recipient is not the connected wallet." };
  }
  if (input.mode === "swap" && slippage.buyToken.toLowerCase() !== ELYSIUM_USDC.toLowerCase()) {
    return { ok: false, error: "Quote buy token is not Elysium USDC." };
  }
  if (input.minBuyAmount == null) {
    return { ok: false, error: "Quote did not include minBuyAmount." };
  }
  if (!slippageAllows(input.buyAmount, input.minBuyAmount, slippageBps) || !slippageAllows(input.buyAmount, slippage.minAmountOut, slippageBps)) {
    return { ok: false, error: "Quote minimum is below the 1% slippage you set." };
  }
  const impactBps = stableImpactBps(input.stablePair, input.sellAmount, input.buyAmount);
  const impact = impactBps == null ? "ok" : impactBand(impactBps);
  if (impact === "block") return { ok: false, error: "Price impact is above 10%." };
  return { ok: true, impactBps, impact };
}
