import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { settleTrade, tradeSuccessCopy } from "./trade-feedback.ts";

describe("tradeSuccessCopy", () => {
  it("formats a buy with shares, dollars, and the average price", () => {
    const copy = tradeSuccessCopy({
      kind: "buy",
      outcome: "Yes",
      shares: 17_000_000n,
      quote: 10_000_000n,
    });
    assert.equal(copy.title, "Bought 17 Yes shares for $10");
    assert.equal(copy.detail, "Avg 0.588 USDC");
  });

  it("formats a sell from the net proceeds", () => {
    const copy = tradeSuccessCopy({
      kind: "sell",
      outcome: "No",
      shares: 4_500_000n,
      quote: 2_250_000n,
    });
    assert.equal(copy.title, "Sold 4.5 No shares for $2.25");
    assert.equal(copy.detail, "Avg 0.500 USDC");
  });

  it("formats a redeem from the paid amount", () => {
    const copy = tradeSuccessCopy({
      kind: "redeem",
      outcome: "Yes",
      shares: 12_000_000n,
      quote: 12_000_000n,
    });
    assert.equal(copy.title, "Redeemed 12 Yes shares for $12");
    assert.equal(copy.detail, "Paid into your wallet");
  });
});

describe("settleTrade", () => {
  it("keeps the success value when the refresh throws", async () => {
    const result = await settleTrade(
      "success",
      () => tradeSuccessCopy({ kind: "buy", outcome: "Yes", shares: 1_000_000n, quote: 1_000_000n }).title,
      async () => {
        throw new Error("Do not know how to serialize a BigInt");
      },
    );
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.value, "Bought 1 Yes shares for $1");
      assert.ok(result.refreshError instanceof Error);
    }
  });

  it("does not report success when the receipt reverted", async () => {
    let refreshed = false;
    const result = await settleTrade(
      "reverted",
      () => "Bought 1 Yes shares for $1",
      async () => {
        refreshed = true;
      },
    );
    assert.deepEqual(result, { ok: false });
    assert.equal(refreshed, false);
  });
});
