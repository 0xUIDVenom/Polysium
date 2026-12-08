import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { deployBlock, exchangeAddress, quoteAddress } from "@/lib/chains";
import { exchangeAbi } from "@/lib/exchange-abi";
import { publicClient } from "@/lib/onchain";

const quoteAbi = [
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const;

export type TierStats =
  | { status: "unavailable" }
  | { status: "error" }
  | { status: "ready"; tvl: bigint; volume: bigint; decimals: number };

export async function readTierStats(): Promise<TierStats> {
  if (!exchangeAddress || !quoteAddress) return { status: "unavailable" };
  const exchange = exchangeAddress;
  const quote = quoteAddress;
  try {
    const decimals = Number(await publicClient.readContract({ address: quote, abi: quoteAbi, functionName: "decimals" }));
    const [tvl, count] = await publicClient.multicall({
      allowFailure: false,
      contracts: [
        { address: exchange, abi: exchangeAbi, functionName: "totalTvl" },
        { address: exchange, abi: exchangeAbi, functionName: "marketCount" },
      ],
    });
    const n = Number(count);
    let volume = 0n;
    if (n > 0) {
      const rows = await publicClient.multicall({
        allowFailure: true,
        contracts: Array.from({ length: n }, (_, id) => ({
          address: exchange,
          abi: exchangeAbi,
          functionName: "volume" as const,
          args: [BigInt(id)] as const,
        })),
      });
      if (rows.some((row) => row.status === "failure")) {
        volume = await volumeFromTrades();
      } else {
        volume = rows.reduce((sum, row) => sum + (row.result as bigint), 0n);
      }
    }
    return { status: "ready", tvl: tvl as bigint, volume, decimals };
  } catch {
    return { status: "error" };
  }
}

async function volumeFromTrades() {
  if (!exchangeAddress || deployBlock === 0n) return 0n;
  const latest = await publicClient.getBlockNumber();
  let total = 0n;
  const span = 2000n;
  for (let start = deployBlock; start <= latest; start += span) {
    const end = start + span - 1n > latest ? latest : start + span - 1n;
    const logs = await publicClient.getLogs({
      address: exchangeAddress,
      event: {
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
      fromBlock: start,
      toBlock: end,
    });
    for (const log of logs) total += log.args.collateral ?? 0n;
  }
  return total;
}

export function useTierStats() {
  return useQuery({
    queryKey: ["tier-stats", exchangeAddress],
    queryFn: readTierStats,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });
}

export function formatQuote(raw: bigint, decimals: number) {
  const value = Number(formatUnits(raw, decimals));
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value >= 100 ? 0 : 2 });
}
