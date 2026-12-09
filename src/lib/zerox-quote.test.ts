import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ELYSIUM_USDC } from "./zerox-proxy.ts";
import {
  exactApproval,
  formatBaseUnits,
  readExecutable,
  readQuote,
  readStatus,
} from "./zerox-quote.ts";

const SPENDER = "0x0000000000001ff3684f28c67538d4d072c22734";
const SETTLER = "0xdef1abe32c034e558cdd535791643c58a13acc10";
const MAX_UINT256 = (1n << 256n) - 1n;

const crossQuote = {
  liquidityAvailable: true,
  allowanceTarget: SPENDER,
  originChainId: 8453,
  destinationChainId: 99901,
  sellToken: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf",
  buyToken: ELYSIUM_USDC,
  issues: {
    allowance: { actual: "0", spender: SPENDER },
    balance: { token: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", actual: "0", expected: "2570" },
    simulationIncomplete: false,
    invalidSwapSourcesPassed: [],
    invalidBridgesPassed: [],
  },
  zid: "0x0d2804bc7404160d778f0f7f",
  quotes: [
    {
      sellAmount: "2570",
      buyAmount: "2016894",
      minBuyAmount: "1996725",
      fees: {
        integratorFee: null,
        zeroExFee: {
          amount: "24",
          token: "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf",
          type: "volume",
        },
        bridgeNativeFee: null,
      },
      gasCosts: {
        chainType: "evm",
        gasPrice: "7610802",
        gasLimit: "151386",
        totalNetworkFee: "1252356913486",
      },
      estimatedTimeSeconds: 1,
      transaction: {
        chainType: "evm",
        details: {
          to: SPENDER,
          data: "0x2213bc0b",
          gas: "151386",
          gasPrice: "7610802",
          value: "0",
        },
      },
      issues: { allowance: { actual: "0", spender: SPENDER }, simulationIncomplete: false },
      quoteId: "0x0d2804bc7404160d778f0f7f4ec037a2",
    },
  ],
};

describe("readQuote", () => {
  it("reads documented cross-chain fields and does not invent a buy amount", () => {
    const read = readQuote(200, crossQuote, "cross");
    assert.equal(read.kind, "quote");
    if (read.kind !== "quote") return;
    assert.equal(read.view.buyAmount, "2016894");
    assert.equal(read.view.minBuyAmount, "1996725");
    assert.equal(read.view.sellAmount, "2570");
    assert.equal(read.view.etaSeconds, 1);
    assert.equal(read.view.networkFeeWei, "1252356913486");
    assert.equal(read.view.fees.length, 1);
    assert.equal(read.view.fees[0]?.label, "0x fee");
    assert.equal(read.view.fees[0]?.amount, "24");
    assert.equal(read.allowance?.spender, SPENDER);
    assert.equal(formatBaseUnits(read.view.buyAmount, 6), "2.016894");

    const missing = readQuote(
      200,
      { liquidityAvailable: true, buyToken: ELYSIUM_USDC, quotes: [{ sellAmount: "1" }] },
      "cross",
    );
    assert.equal(missing.kind, "error");
    if (missing.kind !== "error") return;
    assert.match(missing.message, /buyAmount/);
  });

  it("maps a missing route to unavailable and a missing key to missing-key", () => {
    assert.equal(
      readQuote(200, { liquidityAvailable: false, zid: "0xabc" }, "swap").kind,
      "unavailable",
    );
    assert.equal(
      readQuote(200, { liquidityAvailable: true, quotes: [] }, "cross").kind,
      "unavailable",
    );
    assert.equal(
      readQuote(
        400,
        { name: "TOKEN_NOT_SUPPORTED", message: "Token not supported", data: { zid: "0x1" } },
        "cross",
      ).kind,
      "unavailable",
    );
    assert.equal(
      readQuote(
        400,
        {
          name: "INPUT_INVALID",
          message: "Chain is not supported",
          data: { details: [{ field: "destinationChain", reason: "unsupported" }] },
        },
        "cross",
      ).kind,
      "unavailable",
    );
    assert.equal(
      readQuote(503, { error: "ZEROX_API_KEY is not set on the server." }, "swap").kind,
      "missing-key",
    );
    const badInput = readQuote(400, { error: "buyToken must be Elysium USDC." }, "swap");
    assert.equal(badInput.kind, "error");
  });
});

describe("exactApproval", () => {
  it("approves the quoted sell amount to the quote spender and never the max uint", () => {
    const approval = exactApproval({
      sellAmount: "2570",
      allowance: { actual: "0", spender: SPENDER },
      allowanceTarget: SPENDER,
    });
    assert.equal(approval.kind, "approve");
    if (approval.kind !== "approve") return;
    assert.equal(approval.amount, 2570n);
    assert.ok(approval.amount < MAX_UINT256);
    assert.equal(approval.spender, SPENDER);
    assert.notEqual(approval.spender, SETTLER);

    const enough = exactApproval({
      sellAmount: "2570",
      allowance: { actual: "2570", spender: SPENDER },
      allowanceTarget: SPENDER,
    });
    assert.equal(enough.kind, "skip");

    const noAllowance = exactApproval({
      sellAmount: "2570",
      allowance: null,
      allowanceTarget: SETTLER,
    });
    assert.equal(noAllowance.kind, "skip");
  });

  it("does not fall back to transaction.to when the quote has no spender", () => {
    const firm = readExecutable(
      200,
      {
        liquidityAvailable: true,
        allowanceTarget: null,
        buyToken: ELYSIUM_USDC,
        buyAmount: "1000000",
        sellAmount: "1000000",
        minBuyAmount: "990000",
        totalNetworkFee: "1",
        fees: { integratorFee: null, zeroExFee: null, gasFee: null },
        issues: {
          allowance: null,
          balance: null,
          simulationIncomplete: false,
          invalidSourcesPassed: [],
        },
        transaction: { to: SETTLER, data: "0x1234", gas: "1000", gasPrice: "2", value: "0" },
      },
      "swap",
      {
        chainId: 1,
        address: "0x1111111111111111111111111111111111111111",
        sellToken: "0x2222222222222222222222222222222222222222",
        sellDecimals: 6,
        stablePair: false,
      },
    );
    assert.equal(firm.kind, "error");
    if (firm.kind !== "error") return;
    assert.equal(firm.message, "Quote transaction target is not an official 0x contract.");
    const approval = exactApproval({
      sellAmount: "1000000",
      allowance: null,
      allowanceTarget: SETTLER,
    });
    assert.equal(approval.kind, "skip");
  });

  it("refuses a non-EVM cross-chain transaction instead of inventing one", () => {
    const body = structuredClone(crossQuote);
    body.quotes[0]!.transaction = {
      chainType: "svm",
      details: { serializedTransaction: "aaaa" },
    } as never;
    const read = readExecutable(200, body, "cross");
    assert.equal(read.kind, "unavailable");
  });
});

describe("readStatus", () => {
  it("reads bridge_filled transactions and keeps an unindexed tx pending", () => {
    const filled = readStatus(200, {
      status: "bridge_filled",
      bridge: "relay",
      failure: null,
      transactions: [
        { chainId: 8453, chain: "base", txHash: `0x${"11".repeat(32)}`, timestamp: 1762985805 },
        { chainId: 99901, chain: "elysium", txHash: `0x${"22".repeat(32)}`, timestamp: 1762985833 },
      ],
      zid: "0xeccee60cd76a5084fdff17d4",
    });
    assert.equal(filled.kind, "status");
    if (filled.kind !== "status") return;
    assert.equal(filled.terminal, "filled");
    assert.equal(filled.transactions.length, 2);
    assert.equal(filled.transactions[1]?.chainId, 99901);

    const missing = readStatus(404, {
      name: "TRANSACTION_NOT_FOUND",
      message: "Not found",
      data: { zid: "0x1" },
    });
    assert.equal(missing.kind, "pending");
    const reverted = readStatus(200, {
      status: "origin_tx_reverted",
      failure: { reason: "reverted", status: "failed", transactions: [] },
      transactions: [],
      zid: "0x2",
    });
    assert.equal(reverted.kind, "status");
    if (reverted.kind !== "status") return;
    assert.equal(reverted.terminal, "failed");
    assert.equal(reverted.failureReason, "reverted");
  });
});
