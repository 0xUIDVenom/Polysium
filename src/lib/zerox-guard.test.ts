import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { encodeFunctionData } from "viem";
import { ELYSIUM_USDC, NATIVE_TOKEN } from "./zerox-proxy.ts";
import { ALLOWANCE_HOLDER } from "./zerox-allowlist.ts";
import { exactApproval } from "./zerox-quote.ts";
import { impactBand, screenQuote, slippageAllows, stableImpactBps } from "./zerox-guard.ts";

const USER = "0x1111111111111111111111111111111111111111";
const ATTACKER = "0xdeaddeaddeaddeaddeaddeaddeaddeaddeaddead";
const SELL = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const SETTLER = "0x7130a552999C7e2cae6B38F9336e90c457ABD47d";
const ZID = `0x${"11".repeat(32)}` as const;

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

function callData(recipient: string, minOut = 990_000n, token = SELL, amount = 1_000_000n) {
  const inner = encodeFunctionData({
    abi: executeAbi,
    functionName: "execute",
    args: [{ recipient: recipient as `0x${string}`, buyToken: ELYSIUM_USDC, minAmountOut: minOut }, ["0x"], ZID],
  });
  return encodeFunctionData({
    abi: execAbi,
    functionName: "exec",
    args: [SETTLER, token as `0x${string}`, amount, SETTLER, inner],
  });
}

const base = {
  chainId: 8453,
  to: ALLOWANCE_HOLDER,
  sellToken: SELL,
  sellAmount: 1_000_000n,
  buyAmount: 1_000_000n,
  minBuyAmount: 990_000n,
  user: USER,
  mode: "swap" as const,
  stablePair: true,
  spender: null,
};

describe("screenQuote", () => {
  it("accepts AllowanceHolder calldata whose recipient is the connected wallet", () => {
    const screened = screenQuote({ ...base, data: callData(USER), value: 0n });
    assert.equal(screened.ok, true);
    if (!screened.ok) return;
    assert.equal(screened.impact, "ok");
  });

  it("refuses an unknown target, a foreign recipient, extra value, and a Settler spender", () => {
    const unknown = screenQuote({ ...base, to: ATTACKER, data: callData(USER), value: 0n });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.match(unknown.error, /not an official 0x contract/);

    const recipient = screenQuote({ ...base, data: callData(ATTACKER), value: 0n });
    assert.equal(recipient.ok, false);
    if (!recipient.ok) assert.equal(recipient.error, "Quote recipient is not the connected wallet.");

    const value = screenQuote({ ...base, data: callData(USER), value: 1n });
    assert.equal(value.ok, false);
    if (!value.ok) assert.equal(value.error, "ERC-20 sell value must be 0.");

    const native = screenQuote({
      ...base,
      stablePair: false,
      sellToken: NATIVE_TOKEN,
      sellAmount: 10n,
      data: callData(USER, 990_000n, "0x0000000000000000000000000000000000000000", 0n),
      value: 9n,
    });
    assert.equal(native.ok, false);
    if (!native.ok) assert.equal(native.error, "Native sell value must equal the sell amount.");

    const approval = exactApproval({
      sellAmount: "1000000",
      allowance: { actual: "0", spender: SETTLER },
      allowanceTarget: SETTLER,
    });
    assert.equal(approval.kind, "invalid");
    if (approval.kind === "invalid") assert.match(approval.message, /AllowanceHolder/);
  });

  it("checks minBuyAmount against slippage and blocks impact above 10%", () => {
    assert.equal(slippageAllows(1_000_000n, 990_000n, 100), true);
    assert.equal(slippageAllows(1_000_000n, 989_999n, 100), false);
    const loose = screenQuote({ ...base, data: callData(USER, 980_000n), minBuyAmount: 980_000n, value: 0n });
    assert.equal(loose.ok, false);
    if (!loose.ok) assert.match(loose.error, /slippage/);

    assert.equal(impactBand(300), "ok");
    assert.equal(impactBand(301), "warn");
    assert.equal(impactBand(1000), "warn");
    assert.equal(impactBand(1001), "block");
    assert.equal(stableImpactBps(true, 1_000_000n, 950_000n), 500);
    const warn = screenQuote({
      ...base,
      buyAmount: 950_000n,
      minBuyAmount: 940_500n,
      data: callData(USER, 940_500n),
      value: 0n,
    });
    assert.equal(warn.ok, true);
    if (warn.ok) assert.equal(warn.impact, "warn");
    const blocked = screenQuote({
      ...base,
      buyAmount: 880_000n,
      minBuyAmount: 871_200n,
      data: callData(USER, 871_200n),
      value: 0n,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.error, "Price impact is above 10%.");
  });
});
