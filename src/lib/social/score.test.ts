import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { callReturn, callerStats, formatPct, scoreFromEdges, sidePrice } from "./score.ts";

describe("call score", () => {
  it("pays +138.1% when a YES call at 0.42 wins", () => {
    assert.equal(sidePrice(0.42, 0), 0.42);
    assert.equal(formatPct(callReturn(0.42, 1, "won")), "+138.1%");
  });

  it("pays +25% on NO when YES moves from 0.60 to 0.50", () => {
    const entry = sidePrice(0.6, 1);
    const mark = sidePrice(0.5, 1);
    assert.equal(entry, 0.4);
    assert.equal(mark, 0.5);
    assert.equal(formatPct(callReturn(entry, mark)), "+25.0%");
  });

  it("returns null until three calls", () => {
    assert.equal(scoreFromEdges([20]), null);
    assert.equal(callerStats([{ status: "won", entry: 0.42, mark: 1 }]).score, null);
  });

  it("scores six calls of +20¢ above 80", () => {
    const score = scoreFromEdges([20, 20, 20, 20, 20, 20]);
    assert.ok(score != null && score > 80);
  });

  it("ignores voids", () => {
    const stats = callerStats([
      { status: "void", entry: 0.5, mark: 0.5 },
      { status: "void", entry: 0.2, mark: 0.2 },
      { status: "won", entry: 0.4, mark: 1 },
    ]);
    assert.equal(stats.n, 1);
    assert.equal(stats.resolved, 1);
    assert.equal(stats.score, null);
  });
});
