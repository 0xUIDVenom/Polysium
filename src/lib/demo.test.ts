import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDemoMarkets, priceHistory, resolveDemo } from "./demo.ts";

const NOW = Date.parse("2026-12-08T18:00:00Z");

describe("resolveDemo", () => {
  it("is on only for a non-mainnet preview with no exchange address", () => {
    assert.equal(resolveDemo({ demo: "true", chain: "testnet", exchange: "" }), true);
    assert.equal(resolveDemo({ demo: "true", chain: "mainnet", exchange: "" }), false);
    assert.equal(resolveDemo({ demo: "false", chain: "testnet", exchange: "" }), false);
    assert.equal(resolveDemo({ demo: "true", chain: "testnet", exchange: `0x${"ab".repeat(20)}` }), false);
  });
});

describe("buildDemoMarkets", () => {
  const markets = buildDemoMarkets(NOW);
  const launch = markets.filter((market) => market.layout === "binary");

  it("loads the 15-market launch board", () => {
    assert.equal(launch.length, 15);
    const count = (category: string) => launch.filter((market) => market.category === category).length;
    assert.equal(count("crypto"), 5);
    assert.equal(count("macro"), 2);
    assert.equal(count("sports"), 7);
    assert.equal(count("culture"), 1);
  });

  it("keeps launch markets open, binary, and priced", () => {
    for (const market of launch) {
      assert.equal(market.outcomes.length, 2);
      assert.equal(market.settled, false);
      assert.equal(market.voided, false);
      assert.ok(market.volume > 0);
      const yes = market.outcomes[0];
      const no = market.outcomes[1];
      assert.ok(yes && no);
      assert.ok(yes.price > 0 && yes.price < 100);
      assert.equal(yes.history.at(-1), yes.price);
      assert.equal(yes.history.length, 32);
      assert.ok(Math.abs(yes.price + no.price - 100) < 0.2);
    }
  });

  it("adds rolling 5-minute up or down markets", () => {
    const ids = markets.filter((market) => market.layout === "updown").map((market) => market.id);
    assert.deepEqual(ids.sort(), ["btc-up-5m", "eth-up-5m", "hype-up-5m", "sol-up-5m"]);
  });
});

describe("priceHistory", () => {
  it("is deterministic", () => {
    assert.deepEqual(priceHistory("btc", 48), priceHistory("btc", 48));
  });
});
