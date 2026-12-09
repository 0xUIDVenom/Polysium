export type TradeEvent = {
  marketId: string;
  trader: string;
  outcome: number;
  isBuy: boolean;
  collateral: bigint;
  shares: bigint;
  priceWad: bigint;
  block: number;
  logIndex: number;
};

export type RedeemEvent = {
  marketId: string;
  trader: string;
  net: bigint;
  gross: bigint;
  block: number;
  logIndex: number;
};

export type MarketBook = {
  marketId: string;
  names: string[];
  /** Spot price of each outcome, 1e18 = 1 collateral per share. */
  pricesWad: bigint[];
  status: "open" | "settled" | "void";
};

export type TransferEvent = {
  marketId: string;
  outcome: number;
  from: string;
  to: string;
  shares: bigint;
  block: number;
  logIndex: number;
};

export type PositionView = {
  outcome: number;
  label: string;
  shares: bigint;
  cost: bigint;
  value: bigint;
  /** True when some of these shares arrived by transfer and have no cost basis. */
  transferred: boolean;
};

export type TraderMarket = {
  marketId: string;
  positions: PositionView[];
  realized: bigint;
  unrealized: bigint;
  pnl: bigint;
  closed: boolean;
  /** Received outcome tokens. Excluded from win rate so a transfer cannot mint a win. */
  received: boolean;
};

export type TraderBook = {
  address: string;
  markets: TraderMarket[];
  allTime: bigint;
  wins: number;
  losses: number;
  winRate: number | null;
};

const WAD = 10n ** 18n;
const UNIT = 1_000_000n;

export function outcomeLabel(name: string | undefined, outcome: number): string {
  const raw = (name ?? "").trim();
  const n = raw.toLowerCase();
  if (n === "yes" || n === "no" || n === "up" || n === "down") return n.toUpperCase();
  if (raw) return raw.length > 16 ? `${raw.slice(0, 16)}…` : raw;
  if (outcome === 0) return "YES";
  if (outcome === 1) return "NO";
  return `#${outcome}`;
}

export function formatShares(raw: bigint): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const whole = abs / UNIT;
  const tenths = (abs % UNIT) / 100_000n;
  const text = whole >= 100n && tenths === 0n ? whole.toString() : `${whole}.${tenths}`;
  return negative ? `-${text}` : text;
}

export function formatSignedUsd(raw: bigint): string {
  const sign = raw > 0n ? "+" : raw < 0n ? "-" : "";
  const abs = raw < 0n ? -raw : raw;
  const whole = abs / UNIT;
  const cents = (abs % UNIT) / 10_000n;
  const digits = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (whole >= 1000n && cents === 0n) return `${sign}$${digits}`;
  return `${sign}$${digits}.${cents.toString().padStart(2, "0")}`;
}

export function rawToNumber(raw: bigint): number {
  const sign = raw < 0n ? -1 : 1;
  const abs = raw < 0n ? -raw : raw;
  return (sign * Number(abs)) / 1e6;
}

function mulPrice(shares: bigint, priceWad: bigint): bigint {
  if (shares <= 0n || priceWad <= 0n) return 0n;
  return (shares * priceWad) / WAD;
}

const ZERO = "0x0000000000000000000000000000000000000000";

type Slot = { shares: bigint; cost: bigint; transferred: bigint };
type State = { slots: Map<number, Slot>; realized: bigint; touched: boolean; received: boolean };

function slotOf(state: State, outcome: number): Slot {
  let slot = state.slots.get(outcome);
  if (!slot) {
    slot = { shares: 0n, cost: 0n, transferred: 0n };
    state.slots.set(outcome, slot);
  }
  return slot;
}

/**
 * Realized + unrealized PnL from exchange fills.
 * Buys add cost, sells release average cost, redeems settle the remaining cost
 * against the net payout. Open shares are marked at the given spot price.
 */
function moveOut(slot: Slot, amount: bigint) {
  let left = amount;
  const gifted = left > slot.transferred ? slot.transferred : left;
  slot.transferred -= gifted;
  slot.shares -= gifted;
  left -= gifted;
  if (left <= 0n || slot.shares <= 0n) return;
  const sold = left > slot.shares ? slot.shares : left;
  const removed = slot.shares === 0n ? 0n : (slot.cost * sold) / slot.shares;
  slot.cost -= removed;
  slot.shares -= sold;
}

export function buildBooks(input: {
  trades: TradeEvent[];
  redeems: RedeemEvent[];
  transfers?: TransferEvent[];
  markets: MarketBook[];
}): Map<string, TraderBook> {
  const marks = new Map(input.markets.map((market) => [market.marketId, market]));
  const states = new Map<string, Map<string, State>>();
  const events: Array<{
    block: number;
    logIndex: number;
    kind: "trade" | "redeem" | "transfer";
    trade?: TradeEvent;
    redeem?: RedeemEvent;
    transfer?: TransferEvent;
  }> = [
    ...input.trades.map((trade) => ({
      block: trade.block,
      logIndex: trade.logIndex,
      kind: "trade" as const,
      trade,
    })),
    ...input.redeems.map((redeem) => ({
      block: redeem.block,
      logIndex: redeem.logIndex,
      kind: "redeem" as const,
      redeem,
    })),
    ...(input.transfers ?? []).map((transfer) => ({
      block: transfer.block,
      logIndex: transfer.logIndex,
      kind: "transfer" as const,
      transfer,
    })),
  ];
  events.sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);

  const stateFor = (trader: string, marketId: string) => {
    const key = trader.toLowerCase();
    let byMarket = states.get(key);
    if (!byMarket) {
      byMarket = new Map();
      states.set(key, byMarket);
    }
    let state = byMarket.get(marketId);
    if (!state) {
      state = { slots: new Map(), realized: 0n, touched: false, received: false };
      byMarket.set(marketId, state);
    }
    return state;
  };

  for (const event of events) {
    if (event.kind === "trade" && event.trade) {
      const trade = event.trade;
      const state = stateFor(trade.trader, trade.marketId);
      state.touched = true;
      const slot = slotOf(state, trade.outcome);
      if (trade.isBuy) {
        slot.shares += trade.shares;
        slot.cost += trade.collateral;
      } else {
        const priced = slot.shares > slot.transferred ? slot.shares - slot.transferred : 0n;
        const fromPriced = trade.shares > priced ? priced : trade.shares;
        const removed = priced === 0n ? 0n : (slot.cost * fromPriced) / priced;
        state.realized += fromPriced > 0n ? trade.collateral - removed : 0n;
        slot.cost -= removed;
        slot.shares -= fromPriced;
        const gifted = trade.shares - fromPriced;
        if (gifted > 0n) {
          const cut = gifted > slot.transferred ? slot.transferred : gifted;
          slot.transferred -= cut;
          slot.shares -= cut;
        }
      }
    } else if (event.kind === "transfer" && event.transfer) {
      const transfer = event.transfer;
      const from = transfer.from.toLowerCase();
      const to = transfer.to.toLowerCase();
      if (from === ZERO || to === ZERO || from === to || transfer.shares <= 0n) continue;
      const sender = stateFor(from, transfer.marketId);
      sender.touched = true;
      moveOut(slotOf(sender, transfer.outcome), transfer.shares);
      const receiver = stateFor(to, transfer.marketId);
      receiver.touched = true;
      receiver.received = true;
      const slot = slotOf(receiver, transfer.outcome);
      slot.shares += transfer.shares;
      slot.transferred += transfer.shares;
    } else if (event.redeem) {
      const redeem = event.redeem;
      const state = stateFor(redeem.trader, redeem.marketId);
      state.touched = true;
      if (!state.received) {
        let openCost = 0n;
        for (const slot of state.slots.values()) openCost += slot.cost;
        state.realized += redeem.net - openCost;
      }
      state.slots.clear();
    }
  }

  const books = new Map<string, TraderBook>();
  for (const [address, byMarket] of states) {
    const markets: TraderMarket[] = [];
    for (const [marketId, state] of byMarket) {
      if (!state.touched) continue;
      const mark = marks.get(marketId);
      const positions: PositionView[] = [];
      let unrealized = 0n;
      let openShares = 0n;
      for (const [outcome, slot] of [...state.slots.entries()].sort((a, b) => a[0] - b[0])) {
        if (slot.shares === 0n && slot.cost === 0n) continue;
        const price = mark?.pricesWad[outcome] ?? 0n;
        const priced = slot.shares > slot.transferred ? slot.shares - slot.transferred : 0n;
        const value = mulPrice(priced, price);
        unrealized += value - slot.cost;
        openShares += slot.shares;
        positions.push({
          outcome,
          label: outcomeLabel(mark?.names[outcome], outcome),
          shares: slot.shares,
          cost: slot.cost,
          value,
          transferred: slot.transferred > 0n,
        });
      }
      const closed = mark ? mark.status !== "open" || openShares === 0n : openShares === 0n;
      markets.push({
        marketId,
        positions,
        realized: state.realized,
        unrealized,
        pnl: state.realized + unrealized,
        closed,
        received: state.received,
      });
    }
    let allTime = 0n;
    let wins = 0;
    let losses = 0;
    for (const market of markets) {
      allTime += market.pnl;
      if (!market.closed || market.received) continue;
      if (market.pnl > 0n) wins += 1;
      else if (market.pnl < 0n) losses += 1;
    }
    const decided = wins + losses;
    books.set(address, {
      address,
      markets,
      allTime,
      wins,
      losses,
      winRate: decided ? wins / decided : null,
    });
  }
  return books;
}

export function primaryPosition(market: TraderMarket | undefined): PositionView | null {
  if (!market) return null;
  const open = market.positions.filter((position) => position.shares > 0n);
  if (!open.length) return null;
  return open.sort((a, b) => (a.shares > b.shares ? -1 : 1))[0] ?? null;
}
