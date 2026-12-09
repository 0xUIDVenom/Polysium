import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { feeOf, grossForInvestment, maxHypeIn, slippageBps } from "./swap-route.ts";

describe("grossForInvestment", () => {
  it("leaves the investment after a 0.30% and a 1% fee", () => {
    for (const fee of [0n, 30n, 100n]) {
      for (const investment of [1_000_000n, 10_000_000n, 123_456_789n]) {
        const gross = grossForInvestment(investment, fee);
        assert.ok(gross - feeOf(gross, fee) >= investment);
      }
    }
  });

  it("charges 30 bips on an even amount", () => {
    assert.equal(feeOf(1_000_000n, 30n), 3_000n);
    assert.equal(feeOf(10_000_000n, 100n), 100_000n);
  });
});

describe("maxHypeIn", () => {
  it("adds the clamped slippage and rounds up", () => {
    assert.equal(slippageBps("3"), 300n);
    assert.equal(slippageBps("0.1"), 50n);
    assert.equal(slippageBps("50"), 1_000n);
    assert.equal(maxHypeIn(10_000n, "3"), 10_300n);
    assert.equal(maxHypeIn(1n, "0.5"), 2n);
  });
});
