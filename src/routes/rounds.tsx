import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { Shell } from "@/components/shell";
import { RoundsBoard, type RoundPill, useNow } from "@/components/rounds-board";
import { activeChain, chainTarget, quoteAddress, roundsAddress } from "@/lib/chains";
import { roundsAbi } from "@/lib/elysium-dex";
import { useConnectDialog } from "@/lib/connect";
import { explainTxError, txUrl } from "@/lib/tx";
import { toast } from "sonner";

const roundsDemo = import.meta.env.VITE_DEMO === "true" && chainTarget !== "mainnet";

export const Route = createFileRoute("/rounds")({
  head: () => ({
    meta: [
      { title: "HYPE Up or Down · 5m · Polysium" },
      { name: "description", content: "Five-minute HYPE up or down rounds settled from two pool averages." },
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
  const now = useNow();
  const { address, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: activeChain.id });
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const [busy, setBusy] = useState(false);
  const count = useReadContract({
    address: roundsAddress || undefined,
    chainId: activeChain.id,
    abi: roundsAbi,
    functionName: "assetCount",
    query: { enabled: Boolean(roundsAddress) && !roundsDemo, refetchInterval: 15_000 },
  });
  const assetId = useReadContract({
    address: roundsAddress || undefined,
    chainId: activeChain.id,
    abi: roundsAbi,
    functionName: "assetIds",
    args: [0n],
    query: { enabled: Boolean(roundsAddress) && !roundsDemo && Number(count.data ?? 0n) > 0 },
  });
  const asset = useReadContract({
    address: roundsAddress || undefined,
    chainId: activeChain.id,
    abi: roundsAbi,
    functionName: "assets",
    args: assetId.data ? [assetId.data] : undefined,
    query: { enabled: Boolean(assetId.data) },
  });
  const next = useReadContract({
    address: roundsAddress || undefined,
    chainId: activeChain.id,
    abi: roundsAbi,
    functionName: "nextLock",
    args: assetId.data ? [assetId.data] : undefined,
    query: { enabled: Boolean(assetId.data), refetchInterval: 15_000 },
  });
  const fee = useReadContract({
    address: roundsAddress || undefined,
    chainId: activeChain.id,
    abi: roundsAbi,
    functionName: "feeBps",
    query: { enabled: Boolean(roundsAddress) && !roundsDemo },
  });
  const hasContract = Boolean(roundsAddress) && !roundsDemo;
  const assetCount = count.isSuccess ? Number(count.data ?? 0n) : null;
  const live = roundsDemo || (hasContract && assetCount != null && assetCount > 0 && Boolean(assetId.data));
  const comingSoon = !live;
  const windowSec = asset.data ? Number(asset.data[2]) : 300;
  const nextLock = now == null ? null : roundsDemo || next.data == null ? nextBoundary(now, windowSec) : Number(next.data);
  const betRound = useReadContract({
    address: roundsAddress || undefined,
    chainId: activeChain.id,
    abi: roundsAbi,
    functionName: "roundResult",
    args: assetId.data && nextLock != null ? [assetId.data, BigInt(nextLock)] : undefined,
    query: { enabled: Boolean(assetId.data) && nextLock != null && !roundsDemo, refetchInterval: 15_000 },
  });
  const [past, setPast] = useState<RoundPill[]>([]);

  useEffect(() => {
    if (roundsDemo || !live || nextLock == null || !client || !roundsAddress || !assetId.data) return;
    const rounds = roundsAddress;
    let cancel = false;
    const locks = Array.from({ length: 6 }, (_, index) => BigInt(nextLock - (index + 2) * windowSec)).filter((lock) => lock > 0n);
    void Promise.all(
      locks.map((lock) =>
        client.readContract({ address: rounds, abi: roundsAbi, functionName: "roundResult", args: [assetId.data!, lock] }).then((row) => ({ lock: Number(lock), status: Number(row[6]) })),
      ),
    )
      .then((rows) => {
        if (cancel) return;
        setPast(
          rows
            .filter((row) => row.status === 1 || row.status === 2 || row.status === 3)
            .map((row) => ({ lock: row.lock, label: clock(row.lock), kind: "past" as const, result: row.status === 1 ? "up" as const : row.status === 2 ? "down" as const : "refund" as const })),
        );
      })
      .catch(() => {
        if (!cancel) setPast([]);
      });
    return () => {
      cancel = true;
    };
  }, [client, assetId.data, live, nextLock, windowSec]);

  async function send(functionName: "bet" | "claim" | "settle" | "snapshotEnd", args: readonly unknown[]) {
    if (!roundsAddress || !address || !client || !assetId.data) {
      setConnectOpen(true);
      return;
    }
    setBusy(true);
    const pending = toast.loading("Confirm in Rabby");
    try {
      if (chainId !== activeChain.id) await switchChainAsync({ chainId: activeChain.id });
      if (functionName === "bet" && quoteAddress) {
        const needed = args[3] as bigint;
        const allowance = (await client.readContract({
          address: quoteAddress,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, roundsAddress],
        })) as bigint;
        if (allowance < needed) {
          toast.loading("Approve USDC for this bet", { id: pending });
          const approval = await client.simulateContract({
            address: quoteAddress,
            abi: erc20Abi,
            functionName: "approve",
            args: [roundsAddress, needed],
            account: address,
          });
          const approveHash = await writeContractAsync(approval.request);
          await client.waitForTransactionReceipt({ hash: approveHash });
        }
      }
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

  const liveLock = nextLock == null ? 0 : nextLock - windowSec;
  const settleLock = nextLock == null ? 0 : nextLock - windowSec * 3;
  const paused = Boolean(asset.data?.[7]);
  const chainUp = betRound.data ? Number(formatUnits(betRound.data[1], 6)) : 0;
  const chainDown = betRound.data ? Number(formatUnits(betRound.data[2], 6)) : 0;
  const demo = roundsDemo && now != null && nextLock != null ? demoPrices(now, nextLock) : null;
  const pills = !live || nextLock == null ? [] : roundsDemo ? demoPills(nextLock, windowSec) : chainPills(nextLock, windowSec, past);

  return (
    <RoundsBoard
      demo={roundsDemo}
      comingSoon={comingSoon}
      deployed={live}
      symbol="HYPE"
      paused={paused}
      priceToBeat={comingSoon ? null : (demo?.target ?? null)}
      current={comingSoon ? null : (demo?.current ?? null)}
      series={comingSoon ? null : (demo?.series ?? null)}
      countdown={live && nextLock != null && now != null ? Math.max(0, nextLock - now) : null}
      rangeLabel={comingSoon ? "Coming soon" : nextLock == null ? "" : rangeLabel(liveLock, liveLock + windowSec * 2)}
      betClosesLabel={comingSoon || nextLock == null ? "" : clock(nextLock)}
      betRangeLabel={comingSoon || nextLock == null ? "" : `${clock(nextLock)}–${clock(nextLock + windowSec * 2)}`}
      upPool={comingSoon ? 0 : (demo?.up ?? chainUp)}
      downPool={comingSoon ? 0 : (demo?.down ?? chainDown)}
      feeBps={fee.data != null ? Number(fee.data) : 300}
      minMoveBps={asset.data ? Number(asset.data[3]) : 10}
      walletCap={asset.data ? Number(formatUnits(asset.data[4], 6)) : 2}
      roundCap={asset.data ? Number(formatUnits(asset.data[5], 6)) : 8}
      pills={pills}
      canBet={live && now != null && nextLock != null && !paused && now < nextLock}
      busy={busy}
      betLockLabel={comingSoon || nextLock == null ? "" : clock(nextLock)}
      onBet={(up, units) => {
        if (roundsDemo) {
          toast("Demo only. A mainnet bet is sent after HYPE rounds are added.");
          return;
        }
        if (nextLock == null) return;
        void send("bet", [assetId.data, BigInt(nextLock), up, units, "0x"]);
      }}
      onSettle={() => !roundsDemo && settleLock > 0 && void send("settle", [assetId.data, BigInt(settleLock), "0x"])}
      onSnapshot={() => !roundsDemo && settleLock > 0 && void send("snapshotEnd", [assetId.data, BigInt(settleLock), "0x"])}
      onClaim={(lock) => !roundsDemo && void send("claim", [assetId.data, BigInt(lock)])}
    />
  );
}

function nextBoundary(now: number, windowSec: number) {
  const mod = now % windowSec;
  return mod === 0 ? now + windowSec : now + (windowSec - mod);
}

function clock(unix: number) {
  return new Date(unix * 1000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

function rangeLabel(start: number, end: number) {
  const day = new Date(start * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${day}, ${clock(start)}–${clock(end)} UTC`;
}

function chainPills(nextLock: number, windowSec: number, past: RoundPill[]): RoundPill[] {
  const live = nextLock - windowSec;
  const upcoming = [0, 1, 2].map((step) => {
    const lock = nextLock + step * windowSec;
    return { lock, label: clock(lock), kind: step === 0 ? "next" as const : "later" as const };
  });
  return [{ lock: live, label: clock(live), kind: "live" }, ...upcoming, ...past];
}

function demoPills(nextLock: number, windowSec: number): RoundPill[] {
  const past = [1, 2, 3, 4].map((step) => {
    const lock = nextLock - (step + 1) * windowSec;
    const result = step % 3 === 0 ? "refund" : step % 2 === 0 ? "down" : "up";
    return { lock, label: clock(lock), kind: "past" as const, result: result as "up" | "down" | "refund" };
  });
  return [...chainPills(nextLock, windowSec, []), ...past];
}

function demoPrices(now: number, nextLock: number) {
  const target = 58.94;
  const current = 59.18 + Math.sin(now / 18) * 0.08;
  const series = Array.from({ length: 36 }, (_, index) => {
    const t = index / 35;
    return target + (current - target) * t + Math.sin(index / 4) * 0.03;
  });
  const tilt = (nextLock + now) % 7;
  return { target, current, series, up: 6.4 + tilt / 10, down: 3.1 };
}
