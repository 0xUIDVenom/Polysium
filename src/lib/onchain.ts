import { createPublicClient, formatUnits, http, parseAbiItem, zeroAddress, type Address } from "viem";
import { activeChain, deployBlock, exchangeAddress, quoteAddress, rpcUrl } from "@/lib/chains";
import deployed from "../../public/deployments/99901.json";
import { exchangeAbi } from "@/lib/exchange-abi";
import type { Market, Outcome, Tone } from "@/lib/markets";
import mirrorRows from "../../deployments/hip4-mirrors.json";
import { hip4Question, mirrorAppUrl, parseDescription, resolutionSource, type Hip4MirrorRecord } from "@/lib/hip4";
import { isListedSummary } from "@/lib/listed-markets";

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
  elysium: "/icons/categories/elysium.svg",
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

function slugFor(onchainId: number, question = "") {
  const live = deployed.markets ?? [];
  const planned = deployed.planned ?? [];
  const byQuestion = question ? [...live, ...planned].find((row) => row.question === question) : undefined;
  if (byQuestion) return byQuestion.id;
  return live.find((row) => row.onchainId === onchainId)?.id ?? String(onchainId);
}

function hip4For(onchainId: number, question: string): Market["hip4"] | undefined {
  const rows = mirrorRows as Hip4MirrorRecord[];
  const match =
    rows.find((row) => row.polysiumId === onchainId) ??
    rows.find((row) => {
      const fields = parseDescription(row.descriptionSnapshot);
      return Boolean(fields && hip4Question(row.kind, fields) === question);
    });
  if (!match) return undefined;
  return {
    hlOutcome: match.hlOutcome,
    kind: match.kind,
    appUrl: mirrorAppUrl(match),
    apiCite: resolutionSource(match.hlOutcome),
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
    id: slugFor(id, summary.question),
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
    endsAt: Number(summary.endTime),
    hip4: hip4For(id, summary.question),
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
    if (!isListedSummary(summary)) continue;
    const board = rows[i * 2 + 1] as readonly [readonly string[], readonly bigint[], readonly bigint[], readonly bigint[]];
    markets.push(mapChainMarket(i, summary, board[0], board[1], board[2]));
  }
  return markets;
}

const tradedEvent = parseAbiItem(
  "event Traded(uint256 indexed marketId, address indexed trader, uint8 outcome, bool isBuy, uint256 collateral, uint256 shares, uint256 priceWad)",
);

const LOG_SPAN = 2000n;

type CachedTrade = {
  block: string;
  marketId: string;
  outcome: number;
  price: number;
  trader: string;
  buy: boolean;
  collateral: string;
  tx: string;
  index: number;
};

function tradeCacheKey() {
  return `polysium.trades.v1:${exchangeAddress}:${deployBlock.toString()}`;
}

function readTradeCache(): { through: string; rows: CachedTrade[] } | null {
  if (typeof localStorage === "undefined" || !exchangeAddress) return null;
  try {
    const raw = localStorage.getItem(tradeCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { through?: string; rows?: CachedTrade[] };
    if (!parsed.through || !Array.isArray(parsed.rows)) return null;
    return { through: parsed.through, rows: parsed.rows };
  } catch {
    return null;
  }
}

function writeTradeCache(through: bigint, rows: CachedTrade[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(tradeCacheKey(), JSON.stringify({ through: through.toString(), rows }));
  } catch {
    // A full or blocked cache still leaves the in-memory result for this call.
  }
}

async function logsFromDeployWindow(filter: { marketId?: bigint; trader?: Address }) {
  if (!exchangeAddress || deployBlock === 0n) return [];
  const latest = await publicClient.getBlockNumber();
  const cached = readTradeCache();
  const cachedThrough = cached ? BigInt(cached.through) : deployBlock - 1n;
  let from = cachedThrough + 1n;
  if (from < deployBlock) from = deployBlock;
  const rows = cached?.rows ?? [];
  if (from <= latest) {
    for (let start = from; start <= latest; start += LOG_SPAN) {
      const end = start + LOG_SPAN - 1n > latest ? latest : start + LOG_SPAN - 1n;
      const chunk = await publicClient.getLogs({
        address: exchangeAddress,
        event: tradedEvent,
        fromBlock: start,
        toBlock: end,
      });
      for (const log of chunk) {
        rows.push({
          block: log.blockNumber.toString(),
          marketId: (log.args.marketId ?? 0n).toString(),
          outcome: Number(log.args.outcome ?? 0),
          price: percent(log.args.priceWad ?? 0n),
          trader: (log.args.trader ?? "").toLowerCase(),
          buy: Boolean(log.args.isBuy),
          collateral: (log.args.collateral ?? 0n).toString(),
          tx: log.transactionHash,
          index: log.logIndex ?? 0,
        });
      }
    }
    writeTradeCache(latest, rows);
  }
  return rows.filter((row) => {
    if (filter.marketId != null && row.marketId !== filter.marketId.toString()) return false;
    if (filter.trader && row.trader !== filter.trader.toLowerCase()) return false;
    return true;
  });
}

export async function readPriceHistory(marketId: number): Promise<Map<number, number[]>> {
  if (!exchangeAddress) return new Map();
  const logs = await logsFromDeployWindow({ marketId: BigInt(marketId) });
  const series = new Map<number, number[]>();
  for (const log of logs) {
    const list = series.get(log.outcome) ?? [];
    list.push(log.price);
    series.set(log.outcome, list);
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
      const collateral = Number(formatUnits(BigInt(log.collateral), 6));
      return {
        id: `${log.tx}-${log.index}`,
        label: titles.get(log.marketId) ?? `Market ${log.marketId}`,
        side: log.buy ? "buy" : "sell",
        amount: collateral.toLocaleString("en-US", { style: "currency", currency: "USD" }),
        tx: log.tx,
      };
    });
}

export { quoteAddress };
