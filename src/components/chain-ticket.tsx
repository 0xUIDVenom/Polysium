import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import type { Market } from "@/lib/markets";
import { activeChain, COLLATERAL_SYMBOL, exchangeAddress, quoteAddress } from "@/lib/chains";
import { minAfterSlippage } from "@/lib/outcome-side";
import { exchangeAbi } from "@/lib/exchange-abi";
import { useConnectDialog } from "@/lib/connect";
import { explainTxError, parseTradeAmount, txUrl } from "@/lib/tx";

const chips = [1, 5, 10, 100];

function toastTx(id: string | number, title: string, hash: `0x${string}`, ok: boolean) {
  const url = txUrl(hash);
  const payload = {
    id,
    action: { label: "View", onClick: () => window.open(url, "_blank", "noopener") },
  };
  if (ok) toast.success(title, payload);
  else toast.error(title, payload);
}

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
  const client = usePublicClient({ chainId: activeChain.id });
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("10");
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [slippage, setSlippage] = useState("3");
  const [busy, setBusy] = useState(false);
  const binary = market.outcomes.length === 2;
  const outcome = market.outcomes.find((o) => o.id === outcomeId) ?? market.outcomes[0];
  const index = Math.max(0, market.outcomes.findIndex((o) => o.id === outcome?.id));
  const parsed = parseTradeAmount(amount);
  const units = parsed.ok ? parsed.units : undefined;
  const awaiting =
    !market.settled && !market.voided && (market.endsAt ?? 0) > 0 && market.endsAt! * 1000 <= Date.now();
  const closed = Boolean(market.settled || market.voided || awaiting);

  const balance = useReadContract({
    address: quoteAddress || undefined,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && quoteAddress) },
  });
  const allowance = useReadContract({
    address: quoteAddress || undefined,
    abi: erc20Abi,
    functionName: "allowance",
    args: address && exchangeAddress ? [address, exchangeAddress] : undefined,
    query: { enabled: Boolean(address && quoteAddress && exchangeAddress) },
  });
  const quoted = useReadContract({
    address: exchangeAddress || undefined,
    abi: exchangeAbi,
    functionName: tab === "buy" ? "quoteBuy" : "quoteSell",
    args: units != null && market.onchainId != null ? [BigInt(market.onchainId), index, units] : undefined,
    query: { enabled: Boolean(units != null && exchangeAddress && market.onchainId != null && !closed) },
  });

  const held = outcome?.shares ?? 0n;
  const needsApprove = tab === "buy" && units != null && (allowance.data == null || allowance.data < units);
  const overBalance = tab === "buy" && units != null && balance.data != null && units > balance.data;
  const overShares = tab === "sell" && units != null && units > held;
  const amountMessage = !parsed.ok
    ? parsed.message
    : overBalance
      ? "Insufficient balance."
      : overShares
        ? "Not enough shares."
        : null;

  let quoteLine = "Enter an amount to see the quote.";
  if (parsed.ok && quoted.data != null) {
    if (tab === "buy") {
      const shares = quoted.data as bigint;
      const avg = shares === 0n ? 0 : Number(units) / Number(shares);
      quoteLine = `${formatUnits(shares, 6)} shares · avg ${avg.toFixed(3)} ${COLLATERAL_SYMBOL} · fee 0 · max payout ${formatUnits(shares, 6)}`;
    } else {
      const row = quoted.data as readonly [bigint, bigint, bigint];
      quoteLine = `You receive ${formatUnits(row[2], 6)} ${COLLATERAL_SYMBOL} · fee ${formatUnits(row[1], 6)}`;
    }
  }

  async function ensureChain() {
    if (chainId !== activeChain.id) await switchChainAsync({ chainId: activeChain.id });
  }

  async function send(
    addressTo: `0x${string}`,
    abi: typeof exchangeAbi | typeof erc20Abi,
    functionName: string,
    args: readonly unknown[],
  ) {
    if (!client) throw new Error("No RPC client.");
    const simulation = await client.simulateContract({
      address: addressTo,
      abi,
      functionName,
      args,
      account: address,
      chain: activeChain,
    } as never);
    const hash = await writeContractAsync(simulation.request);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      const error = new Error("The transaction reverted.");
      (error as Error & { hash?: string }).hash = hash;
      throw error;
    }
    return hash;
  }

  async function refreshSpend() {
    await allowance.refetch();
    await balance.refetch();
    await queryClient.invalidateQueries({ queryKey: ["polysium-board"] });
    await queryClient.invalidateQueries({
      predicate: (query) => {
        const key = JSON.stringify(query.queryKey);
        return key.includes("allowance") || key.includes("balanceOf");
      },
    });
  }

  async function submit() {
    if (!binary) return;
    if (!exchangeAddress || !quoteAddress || market.onchainId == null || !outcome) {
      toast.error("Exchange address is not set.");
      return;
    }
    if (!isConnected || !address) {
      setConnectOpen(true);
      return;
    }
    if (!parsed.ok || overBalance || overShares) return;
    setBusy(true);
    const pending = toast.loading(needsApprove ? "Approving collateral" : tab === "buy" ? "Buying" : "Selling");
    try {
      await ensureChain();
      if (tab === "buy" && needsApprove) {
        const hash = await send(quoteAddress, erc20Abi, "approve", [exchangeAddress, parsed.units]);
        await refreshSpend();
        toastTx(pending, `Approved ${amount} ${COLLATERAL_SYMBOL}. Click Buy to place the order.`, hash, true);
        return;
      }
      if (tab === "buy") {
        const shares = (await client!.readContract({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "quoteBuy",
          args: [BigInt(market.onchainId), index, parsed.units],
        })) as bigint;
        const hash = await send(exchangeAddress, exchangeAbi, "buy", [
          BigInt(market.onchainId),
          index,
          parsed.units,
          minAfterSlippage(shares, slippage),
        ]);
        await refreshSpend();
        toastTx(pending, "Bought", hash, true);
      } else {
        const row = (await client!.readContract({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "quoteSell",
          args: [BigInt(market.onchainId), index, parsed.units],
        })) as readonly [bigint, bigint, bigint];
        const hash = await send(exchangeAddress, exchangeAbi, "sell", [
          BigInt(market.onchainId),
          index,
          parsed.units,
          minAfterSlippage(row[2], slippage),
        ]);
        await refreshSpend();
        toastTx(pending, "Sold", hash, true);
      }
    } catch (err) {
      const hash = (err as { hash?: string }).hash;
      const message = explainTxError(err);
      if (hash) toastTx(pending, message, hash as `0x${string}`, false);
      else toast.error(message, { id: pending });
    } finally {
      setBusy(false);
    }
  }

  if (!binary) {
    return (
      <aside className="rounded-2xl border border-line bg-surface p-4">
        <p className="text-sm text-muted">Launch markets are binary. This market is not open for trading.</p>
      </aside>
    );
  }

  const label = awaiting
    ? "Closed, awaiting resolution"
    : closed
    ? market.voided
      ? "Voided"
      : "Settled"
    : !isConnected
      ? "Connect wallet"
      : busy
        ? "Confirm in wallet"
        : needsApprove
          ? "Approve"
          : tab === "buy"
            ? "Buy"
            : "Sell";

  return (
    <aside className="rounded-2xl border border-line bg-surface p-4 lg:sticky lg:top-24">
      <div className="mb-3 flex gap-3 text-sm">
        <button className={`font-semibold ${tab === "buy" ? "text-fg" : "text-muted"}`} onClick={() => setTab("buy")}>
          Buy
        </button>
        <button className={`font-semibold ${tab === "sell" ? "text-fg" : "text-muted"}`} onClick={() => setTab("sell")}>
          Sell
        </button>
        <span className="ml-auto text-xs text-faint">Fee 0</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {market.outcomes.map((o) => (
          <button
            key={o.id}
            onClick={() => onOutcome?.(o.id)}
            className={`h-11 rounded-lg text-sm font-semibold ${o.id === outcome?.id ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted"}`}
          >
            {o.name} {Math.round(o.price)}¢
          </button>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted">{tab === "buy" ? `Spend ${COLLATERAL_SYMBOL}` : "Shares to sell"}</p>
      <input
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        aria-label="Amount"
        className="mt-1 h-12 w-full bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
      />
      <p className={`text-right text-xs ${amountMessage ? "text-down" : "text-faint"}`}>
        {amountMessage ?? `You hold ${formatUnits(held, 6)} · implied ${Math.round(outcome?.price ?? 0)}¢`}
      </p>
      <p className="mt-2 text-right text-xs text-muted">{quoteLine}</p>
      <label className="mt-3 flex items-center justify-between gap-3 text-xs text-muted">
        Slippage
        <span className="inline-flex items-center gap-1">
          <input
            aria-label="Slippage percent"
            inputMode="decimal"
            value={slippage}
            onChange={(event) => setSlippage(event.target.value)}
            className="h-11 w-16 rounded-lg border border-line bg-bg px-2 text-right text-sm text-fg"
          />
          <span>% · 0.5 to 10, default 3</span>
        </span>
      </label>
      <div className="mt-3 flex gap-2">
        {chips.map((c) => (
          <button
            key={c}
            onClick={() => setAmount(String((Number(amount) || 0) + c))}
            className="h-8 flex-1 rounded-lg bg-surface-2 text-xs font-semibold text-muted"
          >
            +{c}
          </button>
        ))}
      </div>
      <button
        disabled={busy || closed || (isConnected && Boolean(amountMessage))}
        onClick={() => {
          if (!isConnected) setConnectOpen(true);
          else void submit();
        }}
        className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink disabled:opacity-50"
      >
        {label}
      </button>
      <p className="mt-3 text-center text-xs text-faint">
        Approve the exact amount, then click Buy. Gas is HYPE on {activeChain.name}.
      </p>
    </aside>
  );
}

export function RedeemButton({ marketId }: { marketId: number }) {
  const { address, isConnected } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: activeChain.id });
  const queryClient = useQueryClient();
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const { chainId } = useAccount();
  const [busy, setBusy] = useState(false);

  async function redeem() {
    if (!exchangeAddress) return;
    if (!isConnected || !address || !client) {
      setConnectOpen(true);
      return;
    }
    setBusy(true);
    const pending = toast.loading("Redeeming");
    try {
      if (chainId !== activeChain.id) await switchChainAsync({ chainId: activeChain.id });
      const simulation = await client.simulateContract({
        address: exchangeAddress,
        abi: exchangeAbi,
        functionName: "redeem",
        args: [BigInt(marketId)],
        account: address,
      });
      const hash = await writeContractAsync(simulation.request);
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        toastTx(pending, "The transaction reverted.", hash, false);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["polysium-board"] });
      await queryClient.invalidateQueries({
        predicate: (query) => JSON.stringify(query.queryKey).includes("balanceOf"),
      });
      toastTx(pending, "Redeemed", hash, true);
    } catch (err) {
      toast.error(explainTxError(err), { id: pending });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      disabled={busy}
      onClick={() => void redeem()}
      className="h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-ink disabled:opacity-50"
    >
      {busy ? "Confirm" : "Redeem"}
    </button>
  );
}
