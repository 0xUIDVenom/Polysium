import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buyQuoteLine, impactPercent, quoteBuyFromReserves } from "./amm-quote.ts";

describe("quoteBuyFromReserves", () => {
  it("matches the live market 0 quote for 5 USDC", () => {
    const shares = quoteBuyFromReserves([30_924_370n, 44_074_074n], 0, 5_000_000n);
    assert.equal(shares, 8_150_784n);
  });

  it("returns null for an empty pool or a zero spend", () => {
    assert.equal(quoteBuyFromReserves([0n, 1n], 0, 1_000_000n), null);
    assert.equal(quoteBuyFromReserves([30_924_370n, 44_074_074n], 0, 0n), null);
  });
});

describe("buyQuoteLine", () => {
  it("shows shares, the average price, and the impact versus spot", () => {
    const line = buyQuoteLine({
      shares: 8_150_784n,
      investment: 5_000_000n,
      spotWad: 587_666_512_121_238_141n,
      symbol: "USDC",
    });
    assert.equal(line, "8.150784 shares · avg 0.613 USDC · impact 4.4%");
    assert.equal(impactPercent(5_000_000n, 8_150_784n, 587_666_512_121_238_141n), "4.4%");
  });
});
