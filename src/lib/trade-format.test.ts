import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatCents,
  formatTradeRow,
  formatUsd,
  isRangeLimit,
  isRateLimit,
  mergeOwnTrade,
  readBlockRange,
  shortWallet,
  timeAgo,
} from "./trade-format.ts";

const EXPLORER = "https://elysium.kinetiq.xyz/explorer";
const REAL_BUY = {
  trader: "0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd",
  collateral: 10_000_000n,
  priceWad: 587_666_512_121_238_141n,
  tx: "0x6cb8d84b76d0a2ac1c4aa2f042d52b6e34c712e069360ba571b250348ed60823",
};

describe("formatTradeRow", () => {
  it("turns a Traded log into a row without inventing fields", () => {
    const row = formatTradeRow({
      marketId: "0",
      trader: REAL_BUY.trader,
      buy: true,
      outcome: 0,
      collateral: REAL_BUY.collateral,
      priceWad: REAL_BUY.priceWad,
      timestamp: 1_700_000_000,
      now: 1_700_000_090,
      tx: REAL_BUY.tx,
      index: 4,
      explorer: EXPLORER,
    });
    assert.equal(row.wallet, "0x4b29…28fd");
    assert.equal(row.action, "Bought");
    assert.equal(row.outcome, "Yes");
    assert.equal(row.amount, "$10");
    assert.equal(row.cents, "58.8¢");
    assert.equal(row.time, "1m ago");
    assert.equal(row.url, `${EXPLORER}/tx/${REAL_BUY.tx}`);
    assert.equal(row.id, `${REAL_BUY.tx}-4`);
  });

  it("labels a sell on No and leaves an empty log list empty", () => {
    const row = formatTradeRow({
      marketId: "1",
      trader: "0x12ab00000000000000000000000000000000cd34",
      buy: false,
      outcome: 1,
      outcomeNames: ["Yes", "No"],
      collateral: 5_000_000n,
      priceWad: 420_000_000_000_000_000n,
      timestamp: 0,
      now: 10,
      tx: "0xabc",
      index: 0,
      explorer: EXPLORER,
    });
    assert.equal(shortWallet("0x12ab00000000000000000000000000000000cd34"), "0x12ab…cd34");
    assert.equal(row.wallet, "0x12ab…cd34");
    assert.equal(row.action, "Sold");
    assert.equal(row.outcome, "No");
    assert.equal(row.amount, "$5");
    assert.equal(row.cents, "42¢");
    assert.equal(row.time, "—");
    assert.deepEqual(
      [] as ReturnType<typeof formatTradeRow>[],
      [],
    );
  });
});

describe("timeAgo", () => {
  const now = 200_000;
  it("uses just now, seconds, minutes, hours, and days", () => {
    assert.equal(timeAgo(now - 2, now), "just now");
    assert.equal(timeAgo(now - 12, now), "12s ago");
    assert.equal(timeAgo(now - 180, now), "3m ago");
    assert.equal(timeAgo(now - 7200, now), "2h ago");
    assert.equal(timeAgo(now - 172800, now), "2d ago");
    assert.equal(timeAgo(0, now), "—");
  });
});

describe("money and cents", () => {
  it("trims whole dollars and rounds the price wad to a cent", () => {
    assert.equal(formatUsd(10_000_000n), "$10");
    assert.equal(formatUsd(2_250_000n), "$2.25");
    assert.equal(formatCents(587_666_512_121_238_141n), "58.8¢");
    assert.equal(formatCents(420_000_000_000_000_000n), "42¢");
  });
});

describe("mergeOwnTrade", () => {
  it("prepends the wallet's fill until the same transaction is in the logs", () => {
    const own = { tx: "0xABC", wallet: "0x12ab…cd34" };
    assert.deepEqual(mergeOwnTrade([], own), [own]);
    assert.deepEqual(mergeOwnTrade([{ tx: "0xabc", wallet: "0x12ab…cd34" }], own), [{ tx: "0xabc", wallet: "0x12ab…cd34" }]);
    assert.deepEqual(mergeOwnTrade([], null), []);
  });
});

describe("readBlockRange", () => {
  it("splits a span above the cap and splits again when the RPC rejects the range", async () => {
    const calls: string[] = [];
    const rows = await readBlockRange(
      1n,
      5n,
      async (from, to) => {
        calls.push(`${from}-${to}`);
        if (to - from + 1n > 2n) throw new Error("block range exceeds limit");
        return [`${from}-${to}`];
      },
      4n,
    );
    assert.deepEqual(calls, ["1-2", "3-5", "3-3", "4-5"]);
    assert.deepEqual(rows, ["1-2", "3-3", "4-5"]);
    assert.equal(isRangeLimit(new Error("response size exceeded")), true);
    assert.equal(isRateLimit(new Error("response size exceeded")), false);
  });

  it("backs off once on a rate-limit exceed instead of splitting the range", async () => {
    const calls: string[] = [];
    const rows = await readBlockRange(
      1n,
      4n,
      async (from, to) => {
        calls.push(`${from}-${to}`);
        if (calls.length === 1) throw new Error("compute units exceeded");
        return [`${from}-${to}`];
      },
      10n,
      0,
    );
    assert.deepEqual(calls, ["1-4", "1-4"]);
    assert.deepEqual(rows, ["1-4"]);
    assert.equal(isRateLimit(new Error("compute units exceeded")), true);
  });

  it("does not swallow a non-range error", async () => {
    await assert.rejects(
      () =>
        readBlockRange(
          1n,
          1n,
          async () => {
            throw new Error("header not found");
          },
          10n,
        ),
      /header not found/,
    );
  });
});
