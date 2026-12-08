import { createPublicClient, formatUnits, http, parseAbiItem, zeroAddress, type Address } from "viem";
import { activeChain, deployBlock, exchangeAddress, quoteAddress, rpcUrl } from "@/lib/chains";
import { exchangeAbi } from "@/lib/exchange-abi";
import type { Market, Outcome, Tone } from "@/lib/markets";

export const publicClient = createPublicClient({
  chain: activeChain,
  transport: http(rpcUrl),
});

const ART: Record<string, string> = {
  crypto: "/art/coin.jpg",
  sports: "/art/soccer.jpg",
  politics: "/art/capitol.jpg",
  elections: "/art/flags.jpg",
  economics: "/art/flags.jpg",
  culture: "/art/film.jpg",
  tech: "/art/chip.jpg",
  climate: "/art/storm.jpg",
  commodities: "/art/oil.jpg",
  finance: "/art/chip.jpg",
  mentions: "/art/speaker.jpg",
};

const TONES: Tone[] = ["up", "info", "series", "down"];

type Summary = {
  question: string;
  category: string;
  tag: string;
  rules: string;
  endTime: bigint;
  settledAt: bigint;
  volume: bigint;
  collateral: bigint;
  settleFraction: number;
  feeBps: number;
  outcomeCount: number;
  status: number;
  winner: number;
  scalar: boolean;
  resolver: Address;
  resolutionSource?: string;
  marketCap?: bigint;
};

function summaryOf(raw: Summary | readonly unknown[]): Summary {
  if (!Array.isArray(raw) && raw && typeof raw === "object" && "question" in raw) return raw;
  const row = raw as readonly unknown[];
  return {
    question: String(row[0]),
    category: String(row[1]),
    tag: String(row[2]),
    rules: String(row[3]),
    endTime: BigInt(row[4] as bigint),
    settledAt: BigInt(row[5] as bigint),
    volume: BigInt(row[6] as bigint),
    collateral: BigInt(row[7] as bigint),
    settleFraction: Number(row[8]),
    feeBps: Number(row[9]),
    outcomeCount: Number(row[10]),
    status: Number(row[11]),
    winner: Number(row[12]),
    scalar: Boolean(row[13]),
    resolver: row[14] as Address,
  };
}

function percent(wad: bigint): number {
  return Math.round((Number(wad) / 1e16) * 10) / 10;
}

function closes(end: bigint, status: number): string {
  if (status === 1) return "Settled";
  if (status === 2) return "Voided";
  const date = new Date(Number(end) * 1000);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function mapChainMarket(
  id: number,
  summaryRaw: Summary | readonly unknown[],
  names: readonly string[],
  prices: readonly bigint[],
  balances: readonly bigint[],
): Market {
  const summary = summaryOf(summaryRaw);
  const outcomes: Outcome[] = names.map((name, index) => {
    const price = percent(prices[index] ?? 0n);
    return {
      id: `${id}:${index}`,
      name,
      price,
      tone: TONES[index % TONES.length] ?? "up",
      history: [price],
      shares: balances[index] ?? 0n,
    };
  });
  return {
    id: String(id),
    onchainId: id,
    title: summary.question,
    category: summary.category || "crypto",
    tag: summary.tag || "Outcome",
    volume: Number(formatUnits(summary.volume, 6)),
    closes: closes(summary.endTime, summary.status),
    image: ART[summary.category] ?? "/art/coin.jpg",
    kind: "event",
    outcomes,
    blurb: summary.rules,
    resolutionSource: summary.resolutionSource,
    feeBps: summary.feeBps,
    settled: summary.status === 1,
    voided: summary.status === 2,
    winner: summary.winner,
    hot: id < 4,
    live: summary.status === 0 && summary.endTime * 1000n < BigInt(Date.now() + 3 * 86400000),
  };
}

export async function readBoard(user: Address = zeroAddress): Promise<Market[]> {
  if (!exchangeAddress) return [];
  const count = await publicClient.readContract({
    address: exchangeAddress,
    abi: exchangeAbi,
    functionName: "marketCount",
  });
  const n = Number(count);
  if (n === 0) return [];
  const contracts = [];
  for (let i = 0; i < n; i++) {
    contracts.push({
      address: exchangeAddress,
      abi: exchangeAbi,
      functionName: "summary" as const,
      args: [BigInt(i)] as const,
    });
    contracts.push({
      address: exchangeAddress,
      abi: exchangeAbi,
      functionName: "outcomeBoard" as const,
      args: [BigInt(i), user] as const,
    });
  }
  const rows = await publicClient.multicall({ contracts, allowFailure: false });
  const markets: Market[] = [];
  for (let i = 0; i < n; i++) {
    const summary = rows[i * 2] as Summary;
    const board = rows[i * 2 + 1] as readonly [readonly string[], readonly bigint[], readonly bigint[], readonly bigint[]];
    markets.push(mapChainMarket(i, summary, board[0], board[1], board[2]));
  }
  return markets;
}

const tradedEvent = parseAbiItem(
  "event Traded(uint256 indexed marketId, address indexed trader, uint8 outcome, bool isBuy, uint256 collateral, uint256 shares, uint256 priceWad)",
);

const LOG_SPAN = 2000n;

async function logsFromDeployWindow(filter: { marketId?: bigint; trader?: Address }) {
  if (!exchangeAddress) return [];
  const latest = await publicClient.getBlockNumber();
  let from = latest > LOG_SPAN ? latest - LOG_SPAN : 0n;
  if (deployBlock > from) from = deployBlock;
  if (from > latest) return [];
  const logs = [];
  for (let start = from; start <= latest; start += LOG_SPAN) {
    const end = start + LOG_SPAN - 1n > latest ? latest : start + LOG_SPAN - 1n;
    const chunk = await publicClient.getLogs({
      address: exchangeAddress,
      event: tradedEvent,
      args: filter,
      fromBlock: start,
      toBlock: end,
    });
    logs.push(...chunk);
  }
  return logs;
}

export async function readPriceHistory(marketId: number): Promise<Map<number, number[]>> {
  if (!exchangeAddress) return new Map();
  const logs = await logsFromDeployWindow({ marketId: BigInt(marketId) });
  const series = new Map<number, number[]>();
  for (const log of logs) {
    const outcome = Number(log.args.outcome ?? 0);
    const price = percent(log.args.priceWad ?? 0n);
    const list = series.get(outcome) ?? [];
    list.push(price);
    series.set(outcome, list);
  }
  return series;
}

export type ChainFill = {
  id: string;
  label: string;
  side: string;
  amount: string;
  tx: string;
};

export async function readUserFills(user: Address, titles: Map<string, string>): Promise<ChainFill[]> {
  if (!exchangeAddress) return [];
  const logs = await logsFromDeployWindow({ trader: user });
  return logs
    .slice(-12)
    .reverse()
    .map((log) => {
      const id = String(log.args.marketId ?? 0n);
      const collateral = Number(formatUnits(log.args.collateral ?? 0n, 6));
      return {
        id: `${log.transactionHash}-${log.logIndex}`,
        label: titles.get(id) ?? `Market ${id}`,
        side: log.args.isBuy ? "buy" : "sell",
        amount: collateral.toLocaleString("en-US", { style: "currency", currency: "USD" }),
        tx: log.transactionHash,
      };
    });
}

export { quoteAddress };
