import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildBooks,
  formatShares,
  formatSignedUsd,
  primaryPosition,
  type MarketBook,
  type TradeEvent,
} from "./pnl.ts";

const WAD = 10n ** 18n;
const USDC = 1_000_000n;

function trade(
  partial: Partial<TradeEvent> & Pick<TradeEvent, "trader" | "isBuy" | "collateral" | "shares">,
): TradeEvent {
  return {
    marketId: "0",
    outcome: 0,
    priceWad: 0n,
    block: 1,
    logIndex: 1,
    ...partial,
  };
}

const open: MarketBook = {
  marketId: "0",
  names: ["Yes", "No"],
  pricesWad: [(6n * WAD) / 10n, (4n * WAD) / 10n],
  status: "open",
};

describe("pnl", () => {
  it("marks a buy at the live price", () => {
    const books = buildBooks({
      trades: [
        trade({
          trader: "0xabc",
          isBuy: true,
          collateral: 10n * USDC,
          shares: 20n * USDC,
          block: 1,
          logIndex: 1,
        }),
      ],
      redeems: [],
      markets: [open],
    });
    const market = books.get("0xabc")?.markets[0];
    assert.equal(market?.pnl, 2n * USDC);
    assert.equal(market?.unrealized, 2n * USDC);
    assert.equal(market?.realized, 0n);
    assert.equal(formatSignedUsd(market?.pnl ?? 0n), "+$2.00");
    const position = primaryPosition(market);
    assert.equal(position?.label, "YES");
    assert.equal(formatShares(position?.shares ?? 0n), "20.0");
  });

  it("realizes average cost when part of the position is sold", () => {
    const books = buildBooks({
      trades: [
        trade({
          trader: "0xabc",
          isBuy: true,
          collateral: 10n * USDC,
          shares: 20n * USDC,
          block: 1,
          logIndex: 1,
        }),
        trade({
          trader: "0xabc",
          isBuy: false,
          collateral: 7n * USDC,
          shares: 10n * USDC,
          block: 2,
          logIndex: 1,
        }),
      ],
      redeems: [],
      markets: [open],
    });
    const market = books.get("0xabc")?.markets[0];
    assert.equal(market?.realized, 2n * USDC);
    assert.equal(market?.pnl, 3n * USDC);
    assert.equal(formatShares(primaryPosition(market)?.shares ?? 0n), "10.0");
  });

  it("settles a redeem against remaining cost", () => {
    const books = buildBooks({
      trades: [trade({ trader: "0xabc", isBuy: true, collateral: 10n * USDC, shares: 20n * USDC })],
      redeems: [
        { marketId: "0", trader: "0xabc", net: 8n * USDC, gross: 8n * USDC, block: 5, logIndex: 1 },
      ],
      markets: [{ ...open, status: "settled", pricesWad: [WAD, 0n] }],
    });
    const market = books.get("0xabc")?.markets[0];
    assert.equal(market?.pnl, -2n * USDC);
    assert.equal(market?.closed, true);
    assert.equal(primaryPosition(market), null);
    assert.equal(books.get("0xabc")?.losses, 1);
    assert.equal(books.get("0xabc")?.winRate, 0);
  });

  it("counts closed markets only toward win rate and sums all-time pnl", () => {
    const books = buildBooks({
      trades: [
        trade({
          marketId: "0",
          trader: "0xabc",
          isBuy: true,
          collateral: 10n * USDC,
          shares: 10n * USDC,
          block: 1,
          logIndex: 1,
        }),
        trade({
          marketId: "0",
          trader: "0xabc",
          isBuy: false,
          collateral: 14n * USDC,
          shares: 10n * USDC,
          block: 2,
          logIndex: 1,
        }),
        trade({
          marketId: "1",
          trader: "0xabc",
          isBuy: true,
          collateral: 4n * USDC,
          shares: 8n * USDC,
          block: 3,
          logIndex: 1,
        }),
      ],
      redeems: [],
      markets: [
        { ...open, pricesWad: [WAD, 0n], status: "settled" },
        { marketId: "1", names: ["Up", "Down"], pricesWad: [WAD / 2n, WAD / 2n], status: "open" },
      ],
    });
    const book = books.get("0xabc");
    assert.equal(book?.wins, 1);
    assert.equal(book?.losses, 0);
    assert.equal(book?.winRate, 1);
    const openPnl = book?.markets.find((market) => market.marketId === "1")?.pnl;
    assert.equal(openPnl, 0n);
    assert.equal(book?.allTime, 4n * USDC);
    assert.equal(formatSignedUsd(book?.allTime ?? 0n), "+$4.00");
    assert.equal(formatShares(12_400_000n), "12.4");
  });

  it("does not treat transferred tokens as a win or as profit", () => {
    const books = buildBooks({
      trades: [],
      redeems: [],
      transfers: [
        {
          marketId: "0",
          outcome: 0,
          from: "0xaaa",
          to: "0xabc",
          shares: 20n * USDC,
          block: 2,
          logIndex: 1,
        },
      ],
      markets: [{ ...open, status: "settled", pricesWad: [WAD, 0n] }],
    });
    const book = books.get("0xabc");
    assert.equal(book?.allTime, 0n);
    assert.equal(book?.wins, 0);
    assert.equal(book?.winRate, null);
    assert.equal(book?.markets[0]?.received, true);
    assert.equal(primaryPosition(book?.markets[0])?.transferred, true);
  });
});
