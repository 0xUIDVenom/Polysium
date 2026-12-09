import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashQueryKey, queryKeyIncludes } from "./query-key.ts";

describe("hashQueryKey", () => {
  it("reproduces the Buy-flow crash and serializes bigint args", () => {
    const quoteKey = [
      "readContract",
      {
        functionName: "quoteBuy",
        args: [0n, 0, 10_000_000n],
      },
    ];
    assert.throws(() => JSON.stringify(quoteKey), /BigInt/);
    const hashed = hashQueryKey(quoteKey);
    assert.match(hashed, /quoteBuy/);
    assert.match(hashed, /10000000/);
    assert.equal(queryKeyIncludes(quoteKey, "balanceOf"), false);
  });

  it("serializes catalog outcome shares that live in query data", () => {
    const boardKey = [
      "polysium-board",
      {
        outcomes: [{ id: "0:1", name: "No", shares: 2_500_000n }],
      },
    ];
    assert.throws(() => JSON.stringify(boardKey), /BigInt/);
    assert.equal(queryKeyIncludes(boardKey, "balanceOf"), false);
    assert.match(hashQueryKey(boardKey), /2500000/);
  });

  it("still finds allowance and balance queries after the bigint is stringified", () => {
    const key = ["readContract", { functionName: "balanceOf", args: [1n] }];
    assert.equal(queryKeyIncludes(key, "balanceOf"), true);
    assert.equal(queryKeyIncludes(key, "allowance"), false);
  });
});
