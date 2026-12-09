import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { Shell } from "@/components/shell";
import { activeChain, quoteAddress, roundsAddress } from "@/lib/chains";
import { roundsAbi } from "@/lib/elysium-dex";
import { useConnectDialog } from "@/lib/connect";
import { explainTxError, parseTradeAmount, txUrl } from "@/lib/tx";
import { toast } from "sonner";

export const Route = createFileRoute("/rounds")({
  head: () => ({
    meta: [
      { title: "Rounds · Polysium" },
      { name: "description", content: "Five-minute up and down rounds settled from a pool average." },
    ],
  }),
  component: RoundsPage,
});

function RoundsPage() {
  return (
    <Shell>
      <RoundsBody />
    </Shell>
  );
}

function RoundsBody() {
  const client = usePublicClient({ chainId: activeChain.id });
  const count = useReadContract({
    address: roundsAddress || undefined,
    abi: roundsAbi,
    functionName: "assetCount",
    query: { enabled: Boolean(roundsAddress), refetchInterval: 15_000 },
  });
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!roundsAddress) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-semibold">5-minute rounds</h1>
        <p className="mt-3 text-sm text-muted">The rounds contract is not deployed. There is no price and no pool to show.</p>
        <Link to="/" className="mt-6 inline-flex min-h-11 items-center text-sm font-semibold text-glow">Back to markets</Link>
      </div>
    );
  }

  const n = Number(count.data ?? 0n);
  const left = 300 - (now % 300);
  const betsOpen = left > 60;

  return (
    <div>
      <h1 className="text-3xl font-semibold">5-minute rounds</h1>
      <p className="mt-2 max-w-xl text-sm text-muted">
        Up wins when the 5-minute average at the end is at least the average at the start. The two HYPE pools must agree. A one-sided round refunds. A stale average refunds. Bets close for the last 60 seconds. Next boundary in {left}s.
      </p>
      {count.isPending ? <div className="mt-6 h-32 animate-pulse rounded-xl bg-surface" /> : null}
      {count.isError ? <p className="mt-6 text-sm text-down">Round data is unavailable.</p> : null}
      {n === 0 && !count.isPending ? <p className="mt-6 text-sm text-muted">No assets have been added.</p> : null}
      <div className="mt-6 grid gap-3 md:grid-cols-2">
        {Array.from({ length: n }, (_, index) => (
          <AssetCard key={index} index={index} betsOpen={betsOpen} clientReady={Boolean(client)} />
        ))}
      </div>
    </div>
  );
}

function AssetCard({ index, betsOpen }: { index: number; betsOpen: boolean; clientReady: boolean }) {
  const { address, isConnected, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: activeChain.id });
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const id = useReadContract({
    address: roundsAddress || undefined,
    abi: roundsAbi,
    functionName: "assetIds",
    args: [BigInt(index)],
  });
  const assetId = id.data;
  const asset = useReadContract({
    address: roundsAddress || undefined,
    abi: roundsAbi,
    functionName: "assets",
    args: assetId ? [assetId] : undefined,
    query: { enabled: Boolean(assetId) },
  });
  const start = useReadContract({
    address: roundsAddress || undefined,
    abi: roundsAbi,
    functionName: "currentStart",
    query: { enabled: Boolean(roundsAddress), refetchInterval: 15_000 },
  });
  const round = useReadContract({
    address: roundsAddress || undefined,
    abi: roundsAbi,
    functionName: "rounds",
    args: assetId && start.data != null ? [assetId, start.data] : undefined,
    query: { enabled: Boolean(assetId && start.data != null), refetchInterval: 15_000 },
  });
  const twap = useReadContract({
    address: roundsAddress || undefined,
    abi: roundsAbi,
    functionName: "twap",
    args: assetId ? [assetId] : undefined,
    query: { enabled: Boolean(assetId), refetchInterval: 15_000 },
  });
  const [amount, setAmount] = useState("1");
  const [busy, setBusy] = useState(false);
  const parsed = parseTradeAmount(amount);
  const row = asset.data;
  const pot = round.data;

  async function send(functionName: "bet" | "claim" | "settle", args: readonly [unknown, ...unknown[]]) {
    if (!roundsAddress || !address || !client) {
      setConnectOpen(true);
      return;
    }
    setBusy(true);
    const pending = toast.loading("Confirm in Rabby");
    try {
      if (chainId !== activeChain.id) await switchChainAsync({ chainId: activeChain.id });
      const simulation = await client.simulateContract({
        address: roundsAddress,
        abi: roundsAbi,
        functionName,
        args: args as never,
        account: address,
      });
      const hash = await writeContractAsync(simulation.request);
      const receipt = await client.waitForTransactionReceipt({ hash });
      toast[receipt.status === "success" ? "success" : "error"](receipt.status === "success" ? "Confirmed" : "Reverted", {
        id: pending,
        action: { label: "View", onClick: () => window.open(txUrl(hash), "_blank", "noopener") },
      });
    } catch (err) {
      toast.error(explainTxError(err), { id: pending });
    } finally {
      setBusy(false);
    }
  }

  const symbol = row ? String(row[0]) : "…";
  const paused = row ? Boolean(row[6]) : false;
  const price = twap.data && twap.data[0] ? `$${Number(formatUnits(twap.data[1], 18)).toFixed(2)}` : "Average unavailable";
  const previous = start.data != null && start.data >= 300n ? start.data - 300n : undefined;
  const up = pot ? formatUnits(pot[1], 6) : "0";
  const down = pot ? formatUnits(pot[2], 6) : "0";

  return (
    <article className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{symbol}</h2>
        <span className="text-xs text-muted">{paused ? "Paused" : "Open"}</span>
      </div>
      <p className="mt-2 text-sm text-muted">5-minute average {price}</p>
      <p className="mt-1 text-sm text-fg">Up pool {up} USDC · Down pool {down} USDC</p>
      <input
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        aria-label={`${symbol} USDC amount`}
        className="mt-3 h-11 w-full rounded-lg border border-line bg-bg px-3 text-right text-lg"
      />
      <div className="mt-3 flex gap-2">
        <button
          disabled={busy || !parsed.ok || !assetId || paused || !betsOpen}
          onClick={() => void send("bet", [assetId, true, parsed.ok ? parsed.units : 0n, "0x"])}
          className="h-11 flex-1 rounded-lg bg-yes text-sm font-semibold text-yes-fg disabled:opacity-40"
        >
          Up
        </button>
        <button
          disabled={busy || !parsed.ok || !assetId || paused || !betsOpen}
          onClick={() => void send("bet", [assetId, false, parsed.ok ? parsed.units : 0n, "0x"])}
          className="h-11 flex-1 rounded-lg bg-no text-sm font-semibold text-no-fg disabled:opacity-40"
        >
          Down
        </button>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          disabled={busy || !assetId || previous == null}
          onClick={() => previous != null && void send("settle", [assetId, previous, "0x"])}
          className="h-11 flex-1 rounded-lg border border-line text-sm font-semibold disabled:opacity-40"
        >
          Settle previous
        </button>
        <button
          disabled={busy || !assetId || previous == null}
          onClick={() => previous != null && void send("claim", [assetId, previous])}
          className="h-11 flex-1 rounded-lg bg-primary text-sm font-semibold text-primary-ink disabled:opacity-40"
        >
          Claim previous
        </button>
      </div>
      {quoteAddress ? null : <p className="mt-2 text-xs text-muted">USDC address is not configured.</p>}
      {!isConnected ? <p className="mt-2 text-xs text-muted">Connect a wallet to bet.</p> : null}
    </article>
  );
}
