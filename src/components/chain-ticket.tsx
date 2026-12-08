import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { erc20Abi, formatUnits, parseUnits } from "viem";
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";
import type { Market } from "@/lib/markets";
import { elysiumTestnet, exchangeAddress, quoteAddress } from "@/lib/chains";
import { exchangeAbi } from "@/lib/exchange-abi";

const chips = [1, 5, 10, 100];

export function ChainTicket({
  market,
  outcomeId,
  onOutcome,
}: {
  market: Market;
  outcomeId?: string;
  onOutcome?: (id: string) => void;
}) {
  const { address, chainId, isConnected } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: elysiumTestnet.id });
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("10");
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [busy, setBusy] = useState(false);
  const outcome = market.outcomes.find((o) => o.id === outcomeId) ?? market.outcomes[0];
  const index = Math.max(0, market.outcomes.findIndex((o) => o.id === outcome?.id));

  async function submit() {
    if (!exchangeAddress || !quoteAddress || market.onchainId == null || !outcome) {
      toast.error("Exchange address is not set");
      return;
    }
    if (!isConnected || !address) {
      toast.error("Connect a wallet");
      return;
    }
    if (!client) {
      toast.error("No RPC client");
      return;
    }
    setBusy(true);
    const pending = toast.loading(tab === "buy" ? "Buying outcome" : "Selling outcome");
    try {
      if (chainId !== elysiumTestnet.id) {
        await switchChainAsync({ chainId: elysiumTestnet.id });
      }
      const units = parseUnits(amount || "0", 6);
      if (units <= 0n) throw new Error("Enter an amount");
      if (tab === "buy") {
        const allowance = await client.readContract({
          address: quoteAddress,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, exchangeAddress],
        });
        if (allowance < units) {
          const approveHash = await writeContractAsync({
            address: quoteAddress,
            abi: erc20Abi,
            functionName: "approve",
            args: [exchangeAddress, units],
            chainId: elysiumTestnet.id,
          });
          await client.waitForTransactionReceipt({ hash: approveHash });
        }
        const quoted = await client.readContract({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "quoteBuy",
          args: [BigInt(market.onchainId), index, units],
        });
        const minShares = (quoted * 97n) / 100n;
        const hash = await writeContractAsync({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "buy",
          args: [BigInt(market.onchainId), index, units, minShares],
          chainId: elysiumTestnet.id,
        });
        await client.waitForTransactionReceipt({ hash });
      } else {
        const quoted = await client.readContract({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "quoteSell",
          args: [BigInt(market.onchainId), index, units],
        });
        const minNet = (quoted[2] * 97n) / 100n;
        const hash = await writeContractAsync({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "sell",
          args: [BigInt(market.onchainId), index, units, minNet],
          chainId: elysiumTestnet.id,
        });
        await client.waitForTransactionReceipt({ hash });
      }
      await queryClient.invalidateQueries({ queryKey: ["polysium-board"] });
      toast.success(tab === "buy" ? "Bought" : "Sold", { id: pending });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Transaction failed";
      toast.error(message.slice(0, 180), { id: pending });
    } finally {
      setBusy(false);
    }
  }

  const price = outcome?.price ?? 0;
  const shares = outcome?.shares ?? 0n;

  return (
    <aside className="rounded-2xl border border-line bg-surface p-4 lg:sticky lg:top-24">
      <div className="mb-3 flex gap-3 text-sm">
        <button className={`font-semibold ${tab === "buy" ? "text-fg" : "text-muted"}`} onClick={() => setTab("buy")}>Buy</button>
        <button className={`font-semibold ${tab === "sell" ? "text-fg" : "text-muted"}`} onClick={() => setTab("sell")}>Sell</button>
        <span className="ml-auto text-xs text-faint">Fee {market.feeBps ?? 0} bps</span>
      </div>
      <p className="mb-2 truncate text-sm font-medium">{outcome?.name}</p>
      <div className="grid grid-cols-2 gap-2">
        {market.outcomes.slice(0, 2).map((o) => (
          <button
            key={o.id}
            onClick={() => onOutcome?.(o.id)}
            className={`h-11 rounded-lg text-sm font-semibold ${o.id === outcome?.id ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted"}`}
          >
            {o.name} {Math.round(o.price)}¢
          </button>
        ))}
      </div>
      {market.outcomes.length > 2 ? (
        <div className="mt-3 space-y-1">
          {market.outcomes.map((o) => (
            <button
              key={o.id}
              onClick={() => onOutcome?.(o.id)}
              className={`flex h-9 w-full items-center justify-between rounded-lg px-2 text-sm ${o.id === outcome?.id ? "bg-surface-2" : ""}`}
            >
              <span className="truncate">{o.name}</span>
              <span className="tabular-nums text-muted">{Math.round(o.price)}¢</span>
            </button>
          ))}
        </div>
      ) : null}
      <p className="mt-4 text-sm text-muted">{tab === "buy" ? "Spend pUSD" : "Shares to sell"}</p>
      <input
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
        aria-label="Amount"
        className="mt-1 h-12 w-full bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
      />
      <p className="text-right text-xs text-faint">
        You hold {formatUnits(shares, 6)} · implied {Math.round(price)}¢
      </p>
      <div className="mt-3 flex gap-2">
        {chips.map((c) => (
          <button key={c} onClick={() => setAmount(String((Number(amount) || 0) + c))} className="h-8 flex-1 rounded-lg bg-surface-2 text-xs font-semibold text-muted">
            +{c}
          </button>
        ))}
      </div>
      <button disabled={busy || market.settled || market.voided} onClick={() => void submit()} className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink disabled:opacity-50">
        {market.settled ? "Settled" : isConnected ? (busy ? "Confirm in wallet" : tab === "buy" ? "Buy" : "Sell") : "Connect wallet"}
      </button>
      <p className="mt-3 text-center text-xs text-faint">Opens free. Sells and redeems pay the market fee. Gas is HYPE.</p>
    </aside>
  );
}
