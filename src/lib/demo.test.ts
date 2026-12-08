import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDemoMarkets, pickCatalogRows, priceHistory, resolveDemo } from "./demo.ts";
import { marketIcon } from "./market-icon.ts";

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

describe("catalog file", () => {
  it("prefers markets.json when it has rows and otherwise keeps the launch set", () => {
    const launch = [{ id: "launch" }] as never;
    const full = [{ id: "full" }] as never;
    assert.equal(pickCatalogRows(full, launch)[0].id, "full");
    assert.equal(pickCatalogRows([], launch)[0].id, "launch");
    assert.equal(pickCatalogRows(undefined, launch)[0].id, "launch");
    const flagged = [
      { id: "ok", flag: "compliance: elections held until counsel" },
      { id: "war", flag: "compliance: BANNED topic (violence/war/military action)" },
      { id: "life", flag: "concerns a public figure's private life" },
    ] as never;
    assert.deepEqual(pickCatalogRows(flagged, launch).map((row) => row.id), ["ok"]);
  });

  it("gives every launch market a real icon, including HYPE", () => {
    const board = buildDemoMarkets(NOW);
    for (const market of board) {
      const icon = marketIcon(market);
      assert.match(icon.src, /^\/icons\/.+\.svg$/);
    }
    const hype = board.filter((market) => market.id.startsWith("hype"));
    assert.ok(hype.length >= 2);
    for (const market of hype) assert.equal(marketIcon(market).src, "/icons/assets/hype.svg");
    assert.equal(marketIcon({ id: "khype-peg", title: "kHYPE", tag: "LST", category: "elysium" }).src, "/icons/assets/khype.svg");
    assert.equal(marketIcon({ id: "elysium-tvl", title: "Elysium TVL", tag: "Chain", category: "elysium" }).src, "/icons/assets/elysium.svg");
  });
});

describe("priceHistory", () => {
  it("is deterministic", () => {
    assert.deepEqual(priceHistory("btc", 48), priceHistory("btc", 48));
  });
});
