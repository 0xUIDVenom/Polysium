import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData } from "viem";
import { createLru, createRateLimit } from "./hip4-cache.ts";
import {
  HIP4_EXCHANGE,
  HIP4_SEED,
  closeMarketAllowed,
  OPENING_MAX_WAD,
  OPENING_MIN_WAD,
  binarySeedReserves,
  confirmMirrorRead,
  createMarketParams,
  descriptionFromRules,
  duplicateMarket,
  farOtmMid,
  hip4Question,
  seedApproveCalldata,
  hyperliquidOutcomeUrl,
  mapSettlement,
  midKey,
  openingPriceWad,
  parseDescription,
  parseHlTime,
  resolveGuards,
  scalarFraction,
  showCloseMarket,
} from "./hip4.ts";

const RECURRING = "class:priceBinary|underlying:HYPE|expiry:20261210-0600|targetPrice:59.159|period:1d";
const TOUCH = "perp:HYPE|priceDescription:HYPE-USDC perp mark|seconds:3|target:65|time:20270101-0000";
const BINARY = "perp:HYPE|priceDescription:HYPE-USDC perp mark|seconds:60|threshold:60.883|time:20261209-0915";

describe("parseDescription", () => {
  it("splits each pair on the first colon only", () => {
    assert.deepEqual(parseDescription(TOUCH), {
      perp: "HYPE",
      priceDescription: "HYPE-USDC perp mark",
      seconds: "3",
      target: "65",
      time: "20270101-0000",
    });
    assert.equal(parseDescription("note:a:b:c")?.note, "a:b:c");
  });

  it("rejects a pair that has no colon", () => {
    assert.equal(parseDescription("perp:HYPE|not-a-pair"), null);
  });
});

describe("midKey", () => {
  it("encodes Yes as 10N and No as 10N+1", () => {
    assert.equal(midKey(64742, 0), "#647420");
    assert.equal(midKey(64742, 1), "#647421");
    assert.equal(midKey(0, 0), "#0");
    assert.equal(midKey(0, 1), "#1");
    assert.notEqual(midKey(64742, 1), `#${10 * (64742 + 1)}`);
  });
});

describe("questions and prices", () => {
  it("phrases the recurring HYPE daily market in UTC", () => {
    const fields = parseDescription(RECURRING);
    assert.ok(fields);
    assert.equal(hip4Question("recurring-priceBinary", fields), "Will HYPE be at or above $59.159 at 06:00 UTC on Dec 10, 2026?");
  });

  it("clamps the Yes mid into the seed range the contract accepts", () => {
    assert.equal(openingPriceWad("0.001"), OPENING_MIN_WAD);
    assert.equal(openingPriceWad("0.995"), OPENING_MAX_WAD);
    assert.equal(openingPriceWad("0.50"), 500_000_000_000_000_000n);
    assert.equal(openingPriceWad("nope"), null);
    assert.ok(binarySeedReserves(OPENING_MIN_WAD));
    assert.equal(binarySeedReserves(OPENING_MIN_WAD - 1n), null);
    assert.ok(binarySeedReserves(OPENING_MAX_WAD));
    assert.equal(binarySeedReserves(OPENING_MAX_WAD + 1n), null);
    assert.ok(OPENING_MIN_WAD > 24n * 10n ** 15n && OPENING_MIN_WAD < 25n * 10n ** 15n);
    assert.ok(OPENING_MAX_WAD > 975n * 10n ** 15n && OPENING_MAX_WAD < 976n * 10n ** 15n);
    assert.equal(farOtmMid("0.001"), true);
    assert.equal(farOtmMid("0.50"), false);
  });

  it("rejects calendar dates that are not real UTC instants", () => {
    assert.equal(parseHlTime("20260231-0000"), null);
    assert.equal(parseHlTime("20260229-0000"), null);
    assert.ok(parseHlTime("20240229-0000"));
    assert.equal(parseHlTime("20261210-2400"), null);
    assert.ok(parseHlTime("20261210-0600"));
  });

  it("builds a verified Hyperliquid outcome URL", () => {
    const recurring = parseDescription(RECURRING);
    const touch = parseDescription(TOUCH);
    const binary = parseDescription(BINARY);
    assert.ok(recurring && touch && binary);
    assert.equal(
      hyperliquidOutcomeUrl({ kind: "recurring-priceBinary", venue: null, fields: recurring }),
      "https://app.hyperliquid.xyz/outcomes/hype-above-59159-yes-dec-10-0600",
    );
    assert.equal(
      hyperliquidOutcomeUrl({ kind: "priceTouch", venue: "out", fields: touch }),
      "https://app.hyperliquid.xyz/outcomes/out:hype-touches-65-by-jan-1-at-1200-am-utc-yes",
    );
    assert.equal(
      hyperliquidOutcomeUrl({ kind: "binaryPrice", venue: "out", fields: binary }),
      "https://app.hyperliquid.xyz/outcomes/out:hype-above-60883-on-dec-9-at-915-am-utc-yes",
    );
  });
});

describe("mapSettlement", () => {
  it("maps fraction 1 to Yes and fraction 0 to No", () => {
    assert.deepEqual(mapSettlement("1.0", false), { kind: "settle", winner: 0 });
    assert.deepEqual(mapSettlement("1", false), { kind: "settle", winner: 0 });
    assert.deepEqual(mapSettlement("0", false), { kind: "settle", winner: 1 });
    assert.deepEqual(mapSettlement("0.0", false), { kind: "settle", winner: 1 });
  });

  it("voids any other binary fraction", () => {
    assert.deepEqual(mapSettlement("0.5", false), { kind: "void" });
    assert.deepEqual(mapSettlement("nope", false), { kind: "void" });
  });

  it("uses settleScalar for a scalar market, including 0 and 1", () => {
    assert.deepEqual(mapSettlement("1.0", true), { kind: "settleScalar", fraction: 1_000_000 });
    assert.deepEqual(mapSettlement("0", true), { kind: "settleScalar", fraction: 0 });
    assert.deepEqual(mapSettlement("0.25", true), { kind: "settleScalar", fraction: 250_000 });
    assert.equal(scalarFraction("1.5"), null);
    assert.deepEqual(mapSettlement("1.5", true), { kind: "void" });
  });
});

describe("resolve guards", () => {
  const snapshot = TOUCH;
  const settled = { spec: { description: snapshot }, settleFraction: "1.0" };

  it("requires end time, a settlement, and the snapshotted description", () => {
    assert.deepEqual(
      resolveGuards({ blockTime: 100, endTime: 200, settled, description: snapshot, snapshot }),
      { ok: false, failures: ["before-end"] },
    );
    assert.deepEqual(
      resolveGuards({ blockTime: 200, endTime: 200, settled: null, description: null, snapshot }),
      { ok: false, failures: ["hl-unsettled", "description-mismatch"] },
    );
    assert.deepEqual(
      resolveGuards({ blockTime: 300, endTime: 200, settled, description: "perp:HYPE|target:1", snapshot }),
      { ok: false, failures: ["description-mismatch"] },
    );
    assert.deepEqual(
      resolveGuards({ blockTime: 300, endTime: 200, settled, description: snapshot, snapshot }),
      { ok: true },
    );
  });

  it("offers closeMarket for a settled priceTouch before end time", () => {
    assert.equal(showCloseMarket("priceTouch", settled), true);
    assert.equal(showCloseMarket("priceTouch", null), false);
    assert.equal(showCloseMarket("binaryPrice", settled), false);
    assert.equal(
      closeMarketAllowed({ kind: "priceTouch", blockTime: 100, endTime: 200, settled, description: snapshot, snapshot }),
      true,
    );
    assert.equal(
      closeMarketAllowed({ kind: "priceTouch", blockTime: 200, endTime: 200, settled, description: snapshot, snapshot }),
      false,
    );
    assert.equal(
      closeMarketAllowed({ kind: "priceTouch", blockTime: 100, endTime: 200, settled, description: "other", snapshot }),
      false,
    );
  });
});

describe("confirm and duplicates", () => {
  const read = { id: 4, question: "Will HYPE be at or above $59.159 at 06:00 UTC on Dec 10, 2026?", endTime: 1_000, status: 0 };

  it("requires the tagged id, question, end time, and an open market", () => {
    assert.equal(confirmMirrorRead({ read, targetId: 4, question: read.question, endTime: 1_000, blockTime: 1_000, action: "resolve" }), true);
    assert.equal(confirmMirrorRead({ read, targetId: 5, question: read.question, endTime: 1_000, blockTime: 1_000, action: "resolve" }), false);
    assert.equal(confirmMirrorRead({ read, targetId: 4, question: "other", endTime: 1_000, blockTime: 1_000, action: "resolve" }), false);
    assert.equal(confirmMirrorRead({ read, targetId: 4, question: read.question, endTime: 1_001, blockTime: 1_000, action: "resolve" }), false);
    assert.equal(confirmMirrorRead({ read: { ...read, status: 1 }, targetId: 4, question: read.question, endTime: 1_000, blockTime: 1_000, action: "resolve" }), false);
    assert.equal(confirmMirrorRead({ read, targetId: 4, question: read.question, endTime: 1_000, blockTime: 999, action: "resolve" }), false);
    assert.equal(confirmMirrorRead({ read, targetId: 4, question: read.question, endTime: 1_000, blockTime: 999, action: "close" }), true);
  });

  it("finds an existing question and end time", () => {
    const rows = [
      { id: 0, question: "other", endTime: 1, status: 0 },
      { id: 4, question: read.question, endTime: 1_000, status: 0 },
    ];
    assert.equal(duplicateMarket(rows, read.question, 1_000)?.id, 4);
    assert.equal(duplicateMarket(rows, read.question, 2), null);
  });
});

describe("cache and rate limit", () => {
  it("keeps a small LRU and expires entries", () => {
    const lru = createLru(2, 1_000);
    lru.set("a", 1, 0);
    lru.set("b", 2, 0);
    lru.set("c", 3, 0);
    assert.equal(lru.get("a", 0), undefined);
    assert.equal(lru.get("b", 0), 2);
    assert.equal(lru.get("c", 500), 3);
    assert.equal(lru.get("c", 1_500), undefined);
  });

  it("stops a key and the global window", () => {
    const limit = createRateLimit(2, 3, 1_000);
    assert.equal(limit.allow("a", 0), true);
    assert.equal(limit.allow("a", 0), true);
    assert.equal(limit.allow("a", 0), false);
    assert.equal(limit.allow("b", 0), true);
    assert.equal(limit.allow("b", 0), false);
    assert.equal(limit.allow("b", 1_000), true);
  });
});

describe("approve spender", () => {
  it("is the hardcoded exchange, not a caller-supplied address", () => {
    assert.equal(HIP4_EXCHANGE, "0x0888f39239835bc91ec82a70f74dd6dff9a073fe");
    const decoded = decodeFunctionData({
      abi: [
        {
          type: "function",
          name: "approve",
          inputs: [
            { name: "spender", type: "address" },
            { name: "amount", type: "uint256" },
          ],
          outputs: [{ name: "", type: "bool" }],
          stateMutability: "nonpayable",
        },
      ],
      data: seedApproveCalldata(),
    });
    assert.equal(String(decoded.args[0]).toLowerCase(), HIP4_EXCHANGE);
    assert.equal(decoded.args[1], HIP4_SEED);
  });
});

describe("createMarketParams", () => {
  it("keeps the HL description verbatim and seeds 40 USDC", () => {
    const params = createMarketParams(
      { outcome: 64742, name: "Recurring", description: RECURRING },
      "0.696005",
    );
    assert.ok(params);
    assert.equal(params.question, "Will HYPE be at or above $59.159 at 06:00 UTC on Dec 10, 2026?");
    assert.equal(
      params.marketRules,
      `${RECURRING} Mirrors Hyperliquid HIP-4 outcome #64742. YES iff the HL outcome settles to settleFraction 1.`,
    );
    assert.equal(descriptionFromRules(params.marketRules), RECURRING);
    assert.match(params.resolutionSource, /settledOutcome/);
    assert.match(params.resolutionSource, /64742/);
    assert.equal(params.seed, "40000000");
    assert.equal(params.cap, "400000000");
    assert.deepEqual(params.outcomes, ["Yes", "No"]);
    assert.equal(params.openingPriceWad, "696005000000000000");
    assert.equal(params.endTime, Math.floor(Date.UTC(2026, 11, 10, 6, 0) / 1000));
  });

  it("does not invent an opening price when the mid is missing", () => {
    assert.equal(createMarketParams({ outcome: 59646, name: "template:priceTouch", description: TOUCH, venue: "out" }, undefined), null);
  });
});
