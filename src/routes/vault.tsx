import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { formatUnits } from "viem";
import { useAccount, useBalance, useReadContract } from "wagmi";
import { toast } from "sonner";
import { Shell } from "@/components/shell";
import { demoMode } from "@/lib/demo";
import { activeChain } from "@/lib/chains";

const SINK = "0x4499aB4fec372f19B09a2a89a8535d2C2CD1dED0" as const;
const USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65" as const;
const vaultAddress = (import.meta.env.VITE_VAULT_ADDRESS as string | undefined)?.trim() ?? "";
const vault = /^0x[a-fA-F0-9]{40}$/.test(vaultAddress) ? (vaultAddress as `0x${string}`) : undefined;

const erc20Balance = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
] as const;

const vaultAbi = [
  { type: "function", name: "cash", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "totalShares", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "navWithdraw", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "vaultFeesAccrued", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "marketCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

export const Route = createFileRoute("/vault")({
  head: () => ({
    meta: [
      { title: "Vault · Polysium" },
      { name: "description", content: "The Polysium vault. Funded by trading fees and $POLYSIUM creator fees. Deposits mint shares. Donations do not." },
    ],
  }),
  component: () => (
    <Shell>
      <VaultPage />
    </Shell>
  ),
});

function VaultPage() {
  const { address } = useAccount();
  const live = !demoMode && Boolean(vault);
  const sinkHype = useBalance({ address: SINK, chainId: activeChain.id, query: { enabled: live } });
  const sinkUsdc = useReadContract({
    address: USDC,
    abi: erc20Balance,
    functionName: "balanceOf",
    args: [SINK],
    query: { enabled: live },
  });
  const nav = useReadContract({ address: vault, abi: vaultAbi, functionName: "navWithdraw", query: { enabled: live } });
  const cash = useReadContract({ address: vault, abi: vaultAbi, functionName: "cash", query: { enabled: live } });
  const fees = useReadContract({ address: vault, abi: vaultAbi, functionName: "vaultFeesAccrued", query: { enabled: live } });
  const shares = useReadContract({ address: vault, abi: vaultAbi, functionName: "totalShares", query: { enabled: live } });
  const [amount, setAmount] = useState("10");

  const navUsdc = live && nav.data != null ? Number(formatUnits(nav.data, 6)) : 0;
  const feeUsdc = live && fees.data != null ? Number(formatUnits(fees.data, 6)) : 0;
  const hype = live && sinkHype.data ? Number(sinkHype.data.formatted) : 0;
  const sinkUsd = live && sinkUsdc.data != null ? Number(formatUnits(sinkUsdc.data, 6)) : 0;
  const empty = navUsdc === 0;

  function onDeposit() {
    toast(demoMode || !address ? "Connect a wallet on Elysium to deposit USDC." : "Deposit is ready when the vault address is configured.");
  }
  function onWithdraw() {
    toast(demoMode || !address ? "Connect a wallet on Elysium to withdraw." : "Withdrawal uses the conservative NAV, including a haircut on stale markets.");
  }

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-xs tracking-wide text-glow uppercase">Vault</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">The book behind the prices</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        Funded by: trading fees (1%) + $POLYSIUM creator fees
      </p>
      {empty ? (
        <p className="mt-4 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          Vault: empty, funded by $POLYSIUM fees
        </p>
      ) : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <Stat label="NAV" value={`${navUsdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`} />
        <Stat label="APR from fees" value={navUsdc > 0 ? `${((feeUsdc / navUsdc) * 100).toFixed(2)}% accrued` : "0.00%"} />
        <Stat label="Fee sink · HYPE" value={hype.toLocaleString("en-US", { maximumFractionDigits: 4 })} hint="Waiting to be swapped into the vault" />
        <Stat label="Vault · USDC" value={(live && cash.data != null ? Number(formatUnits(cash.data, 6)) : sinkUsd).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} />
      </div>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">Deposit or withdraw</h2>
          <p className="text-xs text-faint">{live && shares.data != null ? `${formatUnits(shares.data, 0)} shares exist, including dead shares` : "No depositor shares yet"}</p>
        </div>
        <label className="mt-4 block text-sm text-muted" htmlFor="vault-amount">USDC</label>
        <input
          id="vault-amount"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className="mt-1 h-12 w-full bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
        />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={onDeposit} className="h-12 rounded-lg bg-primary text-sm font-semibold text-primary-ink">Deposit</button>
          <button onClick={onWithdraw} className="h-12 rounded-lg border border-line text-sm font-semibold">Withdraw</button>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-faint">
          A deposit mints shares at the current NAV. Creator fees arrive through the locked sink and mint nothing, so they raise the value of every share instead of giving the sender a claim.
        </p>
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-4">
        <h2 className="font-semibold">Exposure</h2>
        <p className="mt-2 text-sm text-muted">No market has vault inventory yet. A trade needs NAV first. Until then the size cap is zero.</p>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold text-glow">Browse markets</Link>
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs text-faint">{label}</p>
      <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
