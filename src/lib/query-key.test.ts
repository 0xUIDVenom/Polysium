import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hashQueryKey, queryKeyIncludes } from "./query-key.ts";

describe("hashQueryKey", () => {
  it("reproduces the USDC approve/buy refresh crash", () => {
    const queries = [
      ["readContract", { functionName: "quoteBuy", args: [0n, 0, 10_000_000n] }],
      ["readContract", { functionName: "allowance", args: ["0xabc", "0xdef"] }],
      ["readContract", { functionName: "balanceOf", args: ["0xabc"] }],
      ["polysium-board", "0xabc"],
    ];
    assert.throws(() => {
      for (const queryKey of queries) JSON.stringify(queryKey);
    }, /BigInt/);
    const refreshed = queries.filter(
      (queryKey) => queryKeyIncludes(queryKey, "allowance") || queryKeyIncludes(queryKey, "balanceOf"),
    );
    assert.equal(refreshed.length, 2);
    assert.match(hashQueryKey(queries[0]), /10000000/);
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
