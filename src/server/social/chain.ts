import { createPublicClient, decodeEventLog, formatUnits, http, type Address } from "viem";
import { elysium } from "./elysium.ts";
import type { MarketBook, RedeemEvent, TradeEvent, TransferEvent } from "./pnl.ts";

export const MAX_LOG_SPAN = 20_000n;
/** How many bounded getLogs calls one book() may make before it must return. */
export const CHUNKS_PER_PASS = 20;

export type LogRange = { from: bigint; to: bigint };

/** Every span from the deploy block through `latest`. Each span is at most `span` blocks. */
export function indexRanges(latest: bigint, deploy: bigint, span = MAX_LOG_SPAN): LogRange[] {
  if (deploy > latest) return [];
  const ranges: LogRange[] = [];
  let from = deploy;
  while (from <= latest && ranges.length < 10_000) {
    const to = from + span - 1n > latest ? latest : from + span - 1n;
    ranges.push({ from, to });
    if (to >= latest) break;
    from = to + 1n;
  }
  return ranges;
}

export const DEFAULT_EXCHANGE = "0x0888f39239835bc91ec82a70f74dd6dff9a073fe" as Address;
export const DEFAULT_DEPLOY_BLOCK = 20_517_842n;
export const DEFAULT_RPC = "https://rpc.elysium.kinetiq.xyz";

const exchangeAbi = [
  {
    type: "function",
    name: "marketCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "summary",
    stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      {
        name: "s",
        type: "tuple",
        components: [
          { name: "question", type: "string" },
          { name: "category", type: "string" },
          { name: "tag", type: "string" },
          { name: "rules", type: "string" },
          { name: "endTime", type: "uint64" },
          { name: "settledAt", type: "uint64" },
          { name: "volume", type: "uint256" },
          { name: "collateral", type: "uint256" },
          { name: "settleFraction", type: "uint32" },
          { name: "feeBps", type: "uint16" },
          { name: "outcomeCount", type: "uint8" },
          { name: "status", type: "uint8" },
          { name: "winner", type: "uint8" },
          { name: "scalar", type: "bool" },
          { name: "resolver", type: "address" },
          { name: "resolutionSource", type: "string" },
          { name: "marketCap", type: "uint256" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "outcomeBoard",
    stateMutability: "view",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "user", type: "address" },
    ],
    outputs: [
      { name: "names", type: "string[]" },
      { name: "prices", type: "uint256[]" },
      { name: "balances", type: "uint256[]" },
      { name: "pool", type: "uint256[]" },
    ],
  },
  {
    type: "event",
    name: "Traded",
    inputs: [
      { name: "marketId", type: "uint256", indexed: true },
      { name: "trader", type: "address", indexed: true },
      { name: "outcome", type: "uint8", indexed: false },
      { name: "isBuy", type: "bool", indexed: false },
      { name: "collateral", type: "uint256", indexed: false },
      { name: "shares", type: "uint256", indexed: false },
      { name: "priceWad", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Redeemed",
    inputs: [
      { name: "marketId", type: "uint256", indexed: true },
      { name: "trader", type: "address", indexed: true },
      { name: "gross", type: "uint256", indexed: false },
      { name: "net", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "TransferSingle",
    inputs: [
      { name: "operator", type: "address", indexed: true },
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "id", type: "uint256", indexed: false },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "TransferBatch",
    inputs: [
      { name: "operator", type: "address", indexed: true },
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "ids", type: "uint256[]", indexed: false },
      { name: "amounts", type: "uint256[]", indexed: false },
    ],
  },
] as const;

const ZERO = "0x0000000000000000000000000000000000000000";

/** First time we see this tx and log index wins. A second scan of the same log is a no-op. */
export function claimLog(seen: Set<string>, tx: string, logIndex: number): boolean {
  const key = `${tx}:${logIndex}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

function absorbLogs(
  logs: ReadonlyArray<{
    data: `0x${string}`;
    topics: readonly `0x${string}`[] | `0x${string}`[];
    blockNumber: bigint | null;
    logIndex: number | null;
    transactionHash: `0x${string}` | null;
  }>,
  index: {
    trades: TradeEvent[];
    redeems: RedeemEvent[];
    transfers: TransferEvent[];
    seen: Set<string>;
  },
) {
  for (const log of logs) {
    if (!claimLog(index.seen, log.transactionHash ?? "", log.logIndex ?? 0)) continue;
    try {
      const decoded = decodeEventLog({
        abi: exchangeAbi,
        data: log.data,
        topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      });
      if (decoded.eventName === "Traded") {
        index.trades.push({
          marketId: (decoded.args.marketId ?? 0n).toString(),
          trader: (decoded.args.trader ?? "").toLowerCase(),
          outcome: Number(decoded.args.outcome ?? 0),
          isBuy: Boolean(decoded.args.isBuy),
          collateral: BigInt(decoded.args.collateral ?? 0n),
          shares: BigInt(decoded.args.shares ?? 0n),
          priceWad: BigInt(decoded.args.priceWad ?? 0n),
          block: Number(log.blockNumber ?? 0n),
          logIndex: Number(log.logIndex ?? 0),
        });
      } else if (decoded.eventName === "Redeemed") {
        index.redeems.push({
          marketId: (decoded.args.marketId ?? 0n).toString(),
          trader: (decoded.args.trader ?? "").toLowerCase(),
          gross: BigInt(decoded.args.gross ?? 0n),
          net: BigInt(decoded.args.net ?? 0n),
          block: Number(log.blockNumber ?? 0n),
          logIndex: Number(log.logIndex ?? 0),
        });
      } else if (decoded.eventName === "TransferSingle") {
        pushTransfer(
          index.transfers,
          (decoded.args.from ?? ZERO).toLowerCase(),
          (decoded.args.to ?? ZERO).toLowerCase(),
          BigInt(decoded.args.id ?? 0n),
          BigInt(decoded.args.amount ?? 0n),
          Number(log.blockNumber ?? 0n),
          Number(log.logIndex ?? 0),
        );
      } else if (decoded.eventName === "TransferBatch") {
        const ids = decoded.args.ids ?? [];
        const amounts = decoded.args.amounts ?? [];
        for (let i = 0; i < ids.length; i += 1) {
          pushTransfer(
            index.transfers,
            (decoded.args.from ?? ZERO).toLowerCase(),
            (decoded.args.to ?? ZERO).toLowerCase(),
            BigInt(ids[i] ?? 0n),
            BigInt(amounts[i] ?? 0n),
            Number(log.blockNumber ?? 0n),
            Number(log.logIndex ?? 0),
          );
        }
      }
    } catch {
      // Unknown log. The exchange also emits market creation.
    }
  }
}

function pushTransfer(
  transfers: TransferEvent[],
  from: string,
  to: string,
  id: bigint,
  amount: bigint,
  block: number,
  logIndex: number,
) {
  if (from === ZERO || to === ZERO || amount <= 0n) return;
  transfers.push({
    marketId: (id >> 8n).toString(),
    outcome: Number(id & 0xffn),
    from,
    to,
    shares: amount,
    block,
    logIndex,
  });
}

export type ChainSnapshot = {
  blockNumber: bigint;
  prices: number[];
  names: string[];
  status: "open" | "settled" | "void";
};

export type ChainBook = {
  blockNumber: bigint;
  /** False until logs from the deploy block through the tip are in the index. */
  indexed: boolean;
  trades: TradeEvent[];
  redeems: RedeemEvent[];
  transfers?: TransferEvent[];
  markets: MarketBook[];
};

export interface ChainSource {
  snapshot(onchainId: number): Promise<ChainSnapshot>;
  book(): Promise<ChainBook>;
}

type Summary = {
  outcomeCount: number;
  status: number;
  winner: number;
  scalar: boolean;
  settleFraction: number;
};

function asSummary(raw: unknown): Summary {
  if (raw && typeof raw === "object" && "status" in raw) {
    const row = raw as Summary;
    return {
      outcomeCount: Number(row.outcomeCount),
      status: Number(row.status),
      winner: Number(row.winner),
      scalar: Boolean(row.scalar),
      settleFraction: Number(row.settleFraction),
    };
  }
  const row = raw as readonly unknown[];
  return {
    outcomeCount: Number(row[10]),
    status: Number(row[11]),
    winner: Number(row[12]),
    scalar: Boolean(row[13]),
    settleFraction: Number(row[8]),
  };
}

function statusOf(summary: Summary): "open" | "settled" | "void" {
  if (summary.status === 1) return "settled";
  if (summary.status === 2) return "void";
  return "open";
}

/** Mark settled and voided markets at the payout, not the last pool price. */
export function payoutPrices(summary: Summary, spot: bigint[]): bigint[] {
  const n = summary.outcomeCount || spot.length || 2;
  const status = statusOf(summary);
  if (status === "void") {
    const each = 10n ** 18n / BigInt(n);
    return Array.from({ length: n }, () => each);
  }
  if (status === "settled") {
    if (summary.scalar) {
      const fraction = BigInt(summary.settleFraction);
      const yes = (10n ** 18n * fraction) / 1_000_000n;
      return [yes, 10n ** 18n - yes];
    }
    return Array.from({ length: n }, (_, index) => (index === summary.winner ? 10n ** 18n : 0n));
  }
  return spot;
}

function wadNumber(wad: bigint): number {
  const text = formatUnits(wad, 18);
  const value = Number(text);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1e6) / 1e6;
}

type LogIndex = {
  key: string;
  through: bigint;
  trades: TradeEvent[];
  redeems: RedeemEvent[];
  transfers: TransferEvent[];
  seen: Set<string>;
  checkedAt: number;
  failedAt?: number;
};

const LOG_FAIL_COOLDOWN_MS = 30_000;

const globalCache = globalThis as typeof globalThis & {
  __polysiumLogIndex?: LogIndex;
  __polysiumScan?: Promise<unknown>;
};

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const prev = globalCache.__polysiumScan ?? Promise.resolve();
  const run = prev.then(fn, fn);
  globalCache.__polysiumScan = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function createRpcChain(options?: {
  rpcUrl?: string;
  exchange?: Address;
  deployBlock?: bigint;
  now?: () => number;
  ttlMs?: number;
}): ChainSource {
  const rpcUrl = options?.rpcUrl?.trim() || process.env.ELYSIUM_RPC_URL?.trim() || DEFAULT_RPC;
  const exchange = options?.exchange ?? DEFAULT_EXCHANGE;
  const deployBlock = options?.deployBlock ?? DEFAULT_DEPLOY_BLOCK;
  const now = options?.now ?? Date.now;
  const ttl = options?.ttlMs ?? 45_000;
  const client = createPublicClient({
    chain: elysium,
    transport: http(rpcUrl, { timeout: 12_000 }),
  });
  const cacheKey = `${exchange}:${deployBlock}:${rpcUrl}`;
  const snapshots = new Map<number, { at: number; snap: ChainSnapshot }>();

  async function readMarket(id: number, blockNumber: bigint) {
    const [summaryRaw, board] = await Promise.all([
      client.readContract({
        address: exchange,
        abi: exchangeAbi,
        functionName: "summary",
        args: [BigInt(id)],
      }),
      client.readContract({
        address: exchange,
        abi: exchangeAbi,
        functionName: "outcomeBoard",
        args: [BigInt(id), "0x0000000000000000000000000000000000000000"],
      }),
    ]);
    const summary = asSummary(summaryRaw);
    const names = [...board[0]];
    const spot = board[1].map((price) => BigInt(price));
    const pricesWad = payoutPrices(summary, spot);
    return {
      blockNumber,
      snapshot: {
        blockNumber,
        prices: pricesWad.map(wadNumber),
        names,
        status: statusOf(summary),
      } satisfies ChainSnapshot,
      market: {
        marketId: String(id),
        names,
        pricesWad,
        status: statusOf(summary),
      } satisfies MarketBook,
    };
  }

  return {
    async snapshot(onchainId) {
      const hit = snapshots.get(onchainId);
      if (hit && now() - hit.at < ttl) return hit.snap;
      const blockNumber = await client.getBlockNumber();
      const row = await readMarket(onchainId, blockNumber);
      snapshots.set(onchainId, { at: now(), snap: row.snapshot });
      return row.snapshot;
    },
    async book() {
      return exclusive(async () => {
        const blockNumber = await client.getBlockNumber();
        let index = globalCache.__polysiumLogIndex;
        if (!index || index.key !== cacheKey) {
          index = {
            key: cacheKey,
            through: deployBlock - 1n,
            trades: [],
            redeems: [],
            transfers: [],
            seen: new Set(),
            checkedAt: 0,
          };
        }
        index.seen ??= new Set();
        const cooling = index.failedAt != null && now() - index.failedAt < LOG_FAIL_COOLDOWN_MS;
        const fresh =
          index.through >= blockNumber && now() - index.checkedAt < ttl && index.failedAt == null;
        if (!fresh && !cooling) {
          const pending = indexRanges(
            blockNumber,
            index.through + 1n < deployBlock ? deployBlock : index.through + 1n,
          );
          let scanned = 0;
          try {
            for (const range of pending) {
              if (scanned >= CHUNKS_PER_PASS) break;
              const chunk = await client.getLogs({
                address: exchange,
                fromBlock: range.from,
                toBlock: range.to,
              });
              absorbLogs(chunk, index);
              index.through = range.to;
              scanned += 1;
            }
            delete index.failedAt;
          } catch {
            index.failedAt = now();
          }
          index.checkedAt = now();
          globalCache.__polysiumLogIndex = index;
        }
        const indexed = index.failedAt == null && index.through >= blockNumber;
        const count = Number(
          await client.readContract({
            address: exchange,
            abi: exchangeAbi,
            functionName: "marketCount",
          }),
        );
        const markets: MarketBook[] = [];
        for (let id = 0; id < count; id += 1) {
          const row = await readMarket(id, blockNumber);
          markets.push(row.market);
        }
        return {
          blockNumber,
          indexed,
          trades: indexed ? index.trades : [],
          redeems: indexed ? index.redeems : [],
          transfers: indexed ? index.transfers : [],
          markets,
        } satisfies ChainBook;
      });
    },
  };
}
