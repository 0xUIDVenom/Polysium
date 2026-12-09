import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isListedSummary, liveDeploymentRows } from "./listed-markets.ts";

const rows = [
  { id: "hype-ge-60-dec22", onchainId: 0, question: "Will HYPE be at or above $60 at 16:00 UTC on Dec 22, 2026?" },
  { id: "hype-ge-58-dec31", onchainId: 1, question: "Will HYPE be at or above $58 at 16:00 UTC on Dec 31, 2026?" },
  { id: "kntq-above-020-dec31", onchainId: 2, question: "Will KNTQ trade above $0.20 on Dec 31, 2026 at 16:00 UTC?" },
  { id: "kntq-above-015-dec31", onchainId: 3, question: "Will KNTQ trade above $0.15 on Dec 31, 2026 at 16:00 UTC?" },
];

describe("liveDeploymentRows", () => {
  it("keeps only ids below the onchain marketCount", () => {
    const live = liveDeploymentRows(rows, 2);
    assert.deepEqual(live.map((row) => row.onchainId), [0, 1]);
    assert.equal(liveDeploymentRows(rows, 0).length, 0);
  });
});

describe("isListedSummary", () => {
  it("rejects an empty markets() slot", () => {
    assert.equal(isListedSummary({ question: "Will HYPE be at or above $60 at 16:00 UTC on Dec 22, 2026?", outcomeCount: 2 }), true);
    assert.equal(isListedSummary({ question: "", outcomeCount: 0 }), false);
    assert.equal(isListedSummary({ question: "Will KNTQ trade above $0.20?", outcomeCount: 0 }), false);
  });
});
