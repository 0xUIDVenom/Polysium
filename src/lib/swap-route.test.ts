import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  feeOf,
  grossForInvestment,
  hypeSlippageBps,
  hypeSlippageWarns,
  impactWarns,
  maxHypeIn,
  priceImpactBps,
} from "./swap-route.ts";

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

describe("hype slippage", () => {
  it("defaults to 0.5% and warns above 2%", () => {
    assert.equal(hypeSlippageBps(""), 50n);
    assert.equal(hypeSlippageBps("0.5"), 50n);
    assert.equal(hypeSlippageBps("2"), 200n);
    assert.equal(hypeSlippageBps("3"), 300n);
    assert.equal(hypeSlippageWarns("2"), false);
    assert.equal(hypeSlippageWarns("2.1"), true);
    assert.equal(maxHypeIn(10_000n, "0.5"), 10_050n);
  });
});

describe("priceImpactBps", () => {
  it("warns only above 1%", () => {
    const spotIn = 1_000n;
    const spotOut = 100_000n;
    const execIn = 1_000_000n;
    const mild = priceImpactBps(spotIn, spotOut, execIn, 99_000_000n);
    const heavy = priceImpactBps(spotIn, spotOut, execIn, 98_000_000n);
    assert.equal(mild, 100n);
    assert.equal(heavy, 200n);
    assert.equal(impactWarns(mild!), false);
    assert.equal(impactWarns(heavy!), true);
    assert.equal(priceImpactBps(0n, 1n, 1n, 1n), null);
  });
});
