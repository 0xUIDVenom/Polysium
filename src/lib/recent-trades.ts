import { parseAbiItem, type Address } from "viem";
import { deployBlock, exchangeAddress } from "@/lib/chains";
import { publicClient } from "@/lib/onchain";
import { readBlockRange } from "./trade-format.ts";

const tradedEvent = parseAbiItem(
  "event Traded(uint256 indexed marketId, address indexed trader, uint8 outcome, bool isBuy, uint256 collateral, uint256 shares, uint256 priceWad)",
);

/** Conservative window. Larger ranges are split, and an RPC range error splits again. */
export const TRADE_LOG_SPAN = 50_000n;

export type ChainTrade = {
  marketId: string;
  trader: string;
  outcome: number;
  buy: boolean;
  collateral: string;
  priceWad: string;
  blockNumber: string;
  timestamp: number;
  tx: string;
  index: number;
};

export type OwnTrade = {
  tx: string;
  marketId: string;
  wallet: string;
  action: "Bought" | "Sold";
  outcome: string;
  amount: string;
  cents: string;
  url: string;
};

type Cache = { through: bigint; rows: ChainTrade[] };

let cache: Cache | null = null;
const pending = new Map<string, OwnTrade>();
const listeners = new Set<(trade: OwnTrade) => void>();

export function publishOwnTrade(trade: OwnTrade) {
  pending.set(trade.tx.toLowerCase(), trade);
  for (const listener of listeners) listener(trade);
}

export function ownTrades(): OwnTrade[] {
  return [...pending.values()];
}

export function subscribeOwnTrade(listener: (trade: OwnTrade) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dropOwnTrade(tx: string) {
  pending.delete(tx.toLowerCase());
}

/** Test hook. Production calls go through the module cache. */
export function resetTradeCache() {
  cache = null;
  pending.clear();
}

async function logsBetween(from: bigint, to: bigint, address: Address) {
  return readBlockRange(
    from,
    to,
    (start, end) =>
      publicClient.getLogs({
        address,
        event: tradedEvent,
        fromBlock: start,
        toBlock: end,
      }),
    TRADE_LOG_SPAN,
  );
}

async function withTimestamps(rows: ChainTrade[]): Promise<ChainTrade[]> {
  const missing = [...new Set(rows.filter((row) => row.timestamp <= 0).map((row) => row.blockNumber))];
  if (missing.length === 0) return rows;
  const stamps = new Map<string, number>();
  await Promise.all(
    missing.map(async (block) => {
      try {
        const header = await publicClient.getBlock({ blockNumber: BigInt(block) });
        stamps.set(block, Number(header.timestamp));
      } catch {
        stamps.set(block, 0);
      }
    }),
  );
  return rows.map((row) => (row.timestamp > 0 ? row : { ...row, timestamp: stamps.get(row.blockNumber) ?? 0 }));
}

export async function loadRecentTrades(limit = 40): Promise<ChainTrade[]> {
  if (!exchangeAddress || deployBlock === 0n) return [];
  const address = exchangeAddress;
  const latest = await publicClient.getBlockNumber();
  const have = cache && cache.through >= 0n ? cache : null;
  const from = have ? have.through + 1n : deployBlock;
  let rows = have?.rows ?? [];
  if (from <= latest) {
    const logs = await logsBetween(from < deployBlock ? deployBlock : from, latest, address);
    const fresh: ChainTrade[] = logs.map((log) => ({
      marketId: (log.args.marketId ?? 0n).toString(),
      trader: log.args.trader ?? "",
      outcome: Number(log.args.outcome ?? 0),
      buy: Boolean(log.args.isBuy),
      collateral: (log.args.collateral ?? 0n).toString(),
      priceWad: (log.args.priceWad ?? 0n).toString(),
      blockNumber: (log.blockNumber ?? 0n).toString(),
      timestamp: 0,
      tx: log.transactionHash,
      index: log.logIndex ?? 0,
    }));
    const seen = new Set(rows.map((row) => `${row.tx}-${row.index}`));
    rows = [...rows, ...fresh.filter((row) => !seen.has(`${row.tx}-${row.index}`))];
    rows = await withTimestamps(rows);
    cache = { through: latest, rows };
  }
  return [...rows].sort((a, b) => {
    if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? 1 : -1;
    return b.index - a.index;
  }).slice(0, limit);
}
