import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buyTarget, canRedeemPosition, minAfterSlippage, sideQuotes } from "./outcome-side.ts";

const rows = [{ id: "yes" }, { id: "no" }];

describe("buyTarget", () => {
  it("keeps Buy Yes on the row", () => {
    assert.equal(buyTarget(rows, "yes", "yes"), "yes");
    assert.equal(buyTarget(rows, "no", "yes"), "no");
  });

  it("sends Buy No to the opposite side", () => {
    assert.equal(buyTarget(rows, "yes", "no"), "no");
    assert.equal(buyTarget(rows, "no", "no"), "yes");
  });
});

describe("minAfterSlippage", () => {
  it("keeps 97% at the 3% default and clamps the range", () => {
    assert.equal(minAfterSlippage(10_000n, "3"), 9_700n);
    assert.equal(minAfterSlippage(10_000n, "0.5"), 9_950n);
    assert.equal(minAfterSlippage(10_000n, "10"), 9_000n);
    assert.equal(minAfterSlippage(10_000n, "0.1"), 9_950n);
    assert.equal(minAfterSlippage(10_000n, "50"), 9_000n);
  });
});

describe("sideQuotes", () => {
  const yes = { id: "yes", name: "Yes", price: 46 };
  const no = { id: "no", name: "No", price: 54 };

  it("keeps Yes and No prices on the No row", () => {
    const quotes = sideQuotes([yes, no], no);
    assert.equal(quotes.yes.price, 46);
    assert.equal(quotes.yes.label, "Yes");
    assert.equal(quotes.no.price, 54);
    assert.equal(quotes.no.label, "No");
    assert.equal(quotes.yes.id, "yes");
    assert.equal(quotes.no.id, "no");
  });

  it("uses the same prices on the Yes row", () => {
    const quotes = sideQuotes([yes, no], yes);
    assert.equal(quotes.yes.price, 46);
    assert.equal(quotes.no.price, 54);
  });
});

describe("canRedeemPosition", () => {
  it("redeems a winning share and a void share, not a losing share", () => {
    assert.equal(canRedeemPosition({ settled: true, winner: 0, outcomeIndex: 0, shares: 1n }), true);
    assert.equal(canRedeemPosition({ settled: true, winner: 0, outcomeIndex: 1, shares: 1n }), false);
    assert.equal(canRedeemPosition({ voided: true, outcomeIndex: 1, shares: 1n }), true);
    assert.equal(canRedeemPosition({ settled: true, winner: 0, outcomeIndex: 0, shares: 0n }), false);
    assert.equal(canRedeemPosition({ settled: false, outcomeIndex: 0, shares: 1n }), false);
  });
});
