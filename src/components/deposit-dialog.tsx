import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { erc20Abi, parseUnits } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSendTransaction,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { activeChain, elysium } from "@/lib/chains";
import { useConnectDialog } from "@/lib/connect";
import { useDepositDialog } from "@/lib/deposit";
import { hashQueryKey } from "@/lib/query-key";
import { explainTxError } from "@/lib/tx";
import {
  depositSources,
  stableAddresses,
  txLink,
  type DepositSource,
  type DepositToken,
} from "@/lib/zerox-chains";
import { fetchZeroEx } from "@/lib/zerox-client";
import { impactBand, slippageAllows, stableImpactBps } from "@/lib/zerox-guard";
import { ELYSIUM_CHAIN_ID, ELYSIUM_USDC, NATIVE_TOKEN } from "@/lib/zerox-proxy";
import {
  STATUS_LABELS,
  decimalsHint,
  elysiumListed,
  exactApproval,
  formatBaseUnits,
  formatEta,
  readExecutable,
  readQuote,
  readStatus,
  type QuoteView,
} from "@/lib/zerox-quote";

const SLIPPAGE_BPS = "100";

type Panel =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "missing-key" }
  | { kind: "error"; message: string }
  | { kind: "quote"; view: QuoteView; warning?: string };

type Phase =
  | { name: "idle" }
  | { name: "busy"; label: string }
  | { name: "done"; hash: `0x${string}`; links: { label: string; href: string }[] }
  | {
      name: "failed";
      message: string;
      hash?: `0x${string}`;
      links?: { label: string; href: string }[];
    };

function panelFrom(read: ReturnType<typeof readQuote>): Panel {
  if (read.kind === "quote" || read.kind === "executable")
    return { kind: "quote", view: read.kind === "quote" ? read.view : read.quote.view };
  if (read.kind === "unavailable") return { kind: "unavailable" };
  if (read.kind === "missing-key") return { kind: "missing-key" };
  return { kind: "error", message: read.message };
}

function short(value: string) {
  return value.length > 12 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

function feeLine(
  fee: { label: string; amount: string; token: string },
  source: DepositSource,
  sell: DepositToken | null,
): string {
  const decimals = sell
    ? decimalsHint(fee.token, sell.address, sell.decimals, stableAddresses)
    : null;
  const amount = formatBaseUnits(fee.amount, decimals);
  const token = fee.token.toLowerCase();
  if (decimals == null) return `${fee.label} ${amount} of ${short(fee.token)}`;
  if (
    token === ELYSIUM_USDC.toLowerCase() ||
    stableAddresses.some((item) => item.toLowerCase() === token)
  ) {
    return `${fee.label} ${amount} USDC`;
  }
  if (token === NATIVE_TOKEN.toLowerCase()) return `${fee.label} ${amount} ${source.nativeSymbol}`;
  if (sell && token === sell.address.toLowerCase()) return `${fee.label} ${amount} ${sell.label}`;
  return `${fee.label} ${amount}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function DepositDialog() {
  const open = useDepositDialog((s) => s.open);
  const setOpen = useDepositDialog((s) => s.setOpen);
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const { address, chainId, isConnected } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { sendTransactionAsync } = useSendTransaction();
  const queryClient = useQueryClient();
  const [sourceId, setSourceId] = useState(ELYSIUM_CHAIN_ID);
  const [tokenId, setTokenId] = useState("native");
  const [custom, setCustom] = useState("");
  const [amount, setAmount] = useState("");
  const [panel, setPanel] = useState<Panel>({ kind: "idle" });
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [chainsNote, setChainsNote] = useState<"unknown" | "ok" | "absent" | "missing">("unknown");
  const [tick, setTick] = useState(0);
  const quotedFor = useRef("");

  const source = depositSources.find((item) => item.chainId === sourceId) ?? depositSources[0]!;
  const preset = source.tokens.find((token) => token.id === tokenId) ?? null;
  const customOk = /^0x[a-fA-F0-9]{40}$/.test(custom.trim());
  const customAddress = customOk ? (custom.trim() as `0x${string}`) : undefined;
  const decimalsRead = useReadContract({
    chainId: source.chainId,
    address: customAddress,
    abi: erc20Abi,
    functionName: "decimals",
    query: { enabled: open && tokenId === "custom" && Boolean(customAddress) },
  });
  const symbolRead = useReadContract({
    chainId: source.chainId,
    address: customAddress,
    abi: erc20Abi,
    functionName: "symbol",
    query: { enabled: open && tokenId === "custom" && Boolean(customAddress) },
  });
  const balance = useReadContract({
    chainId: elysium.id,
    address: ELYSIUM_USDC,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(open && address) },
  });
  const sourceClient = usePublicClient({ chainId: source.chainId });

  const sell: DepositToken | null =
    tokenId === "custom"
      ? customAddress && typeof decimalsRead.data === "number"
        ? {
            id: "custom",
            label:
              typeof symbolRead.data === "string" && symbolRead.data ? symbolRead.data : "Token",
            address: customAddress,
            decimals: decimalsRead.data,
          }
        : null
      : preset;
  const parsed =
    tokenId === "custom" && amount.trim() && !customOk
      ? { ok: false as const, message: "Enter a token address." }
      : parseAmount(
          amount,
          sell?.decimals ?? null,
          tokenId === "custom" && customOk && decimalsRead.isError,
        );
  const units = parsed?.ok ? parsed.units : "";
  const parsedMessage = parsed && !parsed.ok ? parsed.message : "";
  const sellKey = sell ? `${sell.address}:${sell.decimals}:${sell.label}` : "";

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchZeroEx("swap-chains", {}).then((response) => {
      if (cancelled) return;
      if (response.status === 503) {
        setChainsNote("missing");
        return;
      }
      const listed = elysiumListed(response.body);
      setChainsNote(listed === false ? "absent" : listed === true ? "ok" : "unknown");
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || phase.name !== "idle") return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 12_000);
    return () => window.clearInterval(timer);
  }, [open, phase.name]);

  useEffect(() => {
    if (!open || phase.name !== "idle") return;
    if (!units || !sell) {
      setPanel(parsedMessage ? { kind: "error", message: parsedMessage } : { kind: "idle" });
      return;
    }
    if (source.chainId !== ELYSIUM_CHAIN_ID && !address) {
      setPanel({ kind: "error", message: "Connect a wallet to quote a cross-chain route." });
      return;
    }
    const requestKey = `${source.chainId}:${sellKey}:${units}:${address ?? ""}`;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        if (quotedFor.current !== requestKey) setPanel({ kind: "loading" });
        const mode = source.chainId === ELYSIUM_CHAIN_ID ? "swap" : "cross";
        try {
          const response = await fetchZeroEx(
            mode === "swap" ? "swap-price" : "cross-quotes",
            quoteParams(source, sell, units, address, false),
            controller.signal,
          );
          if (controller.signal.aborted) return;
          quotedFor.current = requestKey;
          const read = readQuote(response.status, response.body, mode);
          setPanel(read.kind === "quote" ? previewPanel(read.view, sell) : panelFrom(read));
        } catch (err) {
          if (
            controller.signal.aborted ||
            (err instanceof DOMException && err.name === "AbortError")
          )
            return;
          setPanel({ kind: "error", message: "The quote request failed." });
        }
      })();
    }, 400);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // `sell` and `parsed` are derived from sellKey / units / source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, phase.name, source, sellKey, units, parsedMessage, address, tick]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phase.name !== "busy") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, phase.name, setOpen]);

  if (!open) return null;

  const sameChain = source.chainId === ELYSIUM_CHAIN_ID;
  const ready = panel.kind === "quote" && parsed?.ok && sell;
  const busy = phase.name === "busy";

  async function refreshBalance() {
    await balance.refetch();
    await queryClient.invalidateQueries({
      predicate: (query) => hashQueryKey(query.queryKey).includes("balanceOf"),
    });
  }

  async function deposit() {
    if (!isConnected || !address) {
      setConnectOpen(true);
      return;
    }
    if (!sell || !parsed?.ok || !sourceClient) return;
    setPhase({ name: "busy", label: "Requesting a firm quote" });
    try {
      const mode = sameChain ? "swap" : "cross";
      const params = quoteParams(source, sell, parsed.units, address, true);
      const wallet = {
        chainId: source.chainId,
        address,
        sellToken: sell.address,
        sellDecimals: sell.decimals,
        stablePair: stableSell(sell),
      };
      let response = await fetchZeroEx(mode === "swap" ? "swap-quote" : "cross-quotes", params);
      let firm = readExecutable(response.status, response.body, mode, wallet);
      if (firm.kind !== "executable") {
        setPanel(panelFrom(firm));
        setPhase({ name: "idle" });
        return;
      }
      if (firm.quote.view.sellAmount !== parsed.units) {
        setPanel({ kind: "quote", view: firm.quote.view });
        setPhase({
          name: "failed",
          message: "The quoted sell amount changed. Review it before signing.",
        });
        return;
      }
      setPhase({ name: "busy", label: "Checking the quote on chain" });
      const precheck = await simulateSwap(sourceClient, address, firm.quote.call);
      if (precheck && !/allowance/i.test(precheck)) {
        setPhase({ name: "failed", message: `Simulation failed. ${precheck}` });
        return;
      }
      const needsApproval = Boolean(precheck && /allowance/i.test(precheck));
      if (chainId !== source.chainId) {
        setPhase({ name: "busy", label: `Switching to ${source.name}` });
        await switchChainAsync({ chainId: source.chainId });
      }
      const nativeSell = sell.address.toLowerCase() === NATIVE_TOKEN.toLowerCase();
      let restoreAllowance = 0n;
      let approvedSpender: `0x${string}` | null = null;
      let approval = nativeSell
        ? ({ kind: "skip" } as const)
        : exactApproval({
            sellAmount: firm.quote.view.sellAmount,
            allowance: firm.quote.allowance,
            allowanceTarget: firm.quote.allowanceTarget,
          });
      if (approval.kind === "invalid") {
        setPhase({ name: "failed", message: approval.message });
        return;
      }
      if (needsApproval && nativeSell) {
        setPhase({ name: "failed", message: `Simulation failed. ${precheck}` });
        return;
      }
      if (needsApproval && approval.kind !== "approve") {
        setPhase({ name: "failed", message: "Simulation failed. The quote did not name the 0x AllowanceHolder." });
        return;
      }
      if (needsApproval && approval.kind === "approve") {
        const granted = approval;
        restoreAllowance = BigInt(firm.quote.allowance?.actual ?? "0");
        setPhase({
          name: "busy",
          label: `Approving ${formatBaseUnits(approval.amount.toString(), sell.decimals)} ${sell.label}`,
        });
        const approveHash = await writeContractAsync({
          chainId: source.chainId,
          address: sell.address,
          abi: erc20Abi,
          functionName: "approve",
          args: [approval.spender, approval.amount],
        });
        const approveReceipt = await sourceClient.waitForTransactionReceipt({ hash: approveHash });
        if (approveReceipt.status !== "success") {
          setPhase({ name: "failed", message: "The approval reverted.", hash: approveHash });
          return;
        }
        approvedSpender = granted.spender;
        const undo = () =>
          resetExactAllowance(sourceClient, writeContractAsync, source.chainId, sell.address, granted.spender, restoreAllowance);
        response = await fetchZeroEx(mode === "swap" ? "swap-quote" : "cross-quotes", params);
        firm = readExecutable(response.status, response.body, mode, wallet);
        if (firm.kind !== "executable") {
          await undo();
          setPanel(panelFrom(firm));
          setPhase({ name: "failed", message: firm.kind === "error" ? firm.message : "The quote changed after approval. The allowance was reset." });
          return;
        }
        if (firm.quote.view.sellAmount !== parsed.units) {
          await undo();
          setPanel({ kind: "quote", view: firm.quote.view });
          setPhase({
            name: "failed",
            message: "The quoted sell amount changed after approval. The allowance was reset.",
          });
          return;
        }
        approval = nativeSell
          ? { kind: "skip" }
          : exactApproval({
              sellAmount: firm.quote.view.sellAmount,
              allowance: firm.quote.allowance,
              allowanceTarget: firm.quote.allowanceTarget,
            });
        if (approval.kind === "approve") {
          const sameSpender =
            approval.spender.toLowerCase() === granted.spender.toLowerCase() &&
            approval.amount <= granted.amount;
          if (!sameSpender) {
            await undo();
            setPhase({
              name: "failed",
              message: "The allowance is still short of the quoted amount. The allowance was reset.",
            });
            return;
          }
        }
        if (approval.kind === "invalid") {
          await undo();
          setPhase({ name: "failed", message: `${approval.message} The allowance was reset.` });
          return;
        }
      }
      const simulated = await simulateSwap(sourceClient, address, firm.quote.call);
      if (simulated) {
        if (approvedSpender) {
          await resetExactAllowance(
            sourceClient,
            writeContractAsync,
            source.chainId,
            sell.address,
            approvedSpender,
            restoreAllowance,
          );
        }
        setPhase({ name: "failed", message: `Simulation failed. ${simulated}` });
        return;
      }
      setPhase({ name: "busy", label: "Sign the swap in your wallet" });
      const call = firm.quote.call;
      let hash: `0x${string}`;
      try {
        hash = await sendTransactionAsync({
        chainId: source.chainId,
        to: call.to,
        data: call.data,
        value: call.value,
        gas: call.gas,
        gasPrice: call.gasPrice,
        });
      } catch (err) {
        if (approvedSpender) {
          await resetExactAllowance(sourceClient, writeContractAsync, source.chainId, sell.address, approvedSpender, restoreAllowance);
        }
        setPhase({ name: "failed", message: explainTxError(err) });
        return;
      }
      setPhase({ name: "busy", label: "Waiting for the origin transaction" });
      const receipt = await sourceClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        if (approvedSpender) {
          await resetExactAllowance(sourceClient, writeContractAsync, source.chainId, sell.address, approvedSpender, restoreAllowance);
        }
        setPhase({ name: "failed", message: "The swap reverted. The allowance was reset.", hash });
        return;
      }
      const links = linksFor(source.chainId, hash, []);
      if (sameChain) {
        if (chainId !== activeChain.id) {
          try {
            await switchChainAsync({ chainId: activeChain.id });
          } catch {
            /* The dialog still reads the Elysium USDC balance on chain 99901. */
          }
        }
        await refreshBalance();
        setPhase({ name: "done", hash, links });
        return;
      }
      setPhase({ name: "busy", label: "Bridge pending" });
      for (let attempt = 0; attempt < 45; attempt += 1) {
        if (attempt) await sleep(4_000);
        const statusResponse = await fetchZeroEx("cross-status", {
          originChain: String(source.chainId),
          originTxHash: hash,
          quoteId: firm.quote.quoteId ?? undefined,
        });
        const status = readStatus(statusResponse.status, statusResponse.body);
        if (status.kind === "error") continue;
        if (status.kind === "pending") {
          setPhase({ name: "busy", label: status.message });
          continue;
        }
        const label = STATUS_LABELS[status.status] ?? status.status;
        if (status.terminal === "pending") {
          setPhase({ name: "busy", label });
          continue;
        }
        const nextLinks = linksFor(source.chainId, hash, status.transactions);
        if (status.terminal === "failed") {
          setPhase({ name: "failed", message: status.failureReason ?? label, hash });
          return;
        }
        if (chainId !== activeChain.id) {
          try {
            await switchChainAsync({ chainId: activeChain.id });
          } catch {
            /* Balance is read on chain 99901 from this dialog. */
          }
        }
        await refreshBalance();
        setPhase({ name: "done", hash, links: nextLinks });
        return;
      }
      setPhase({
        name: "failed",
        message:
          "The bridge has not reported a fill. The source transaction is below. Check the explorer and the Relay status page. Polysium does not hold these funds.",
        hash,
        links: [
          ...linksFor(source.chainId, hash, []),
          { label: "Relay status", href: `https://relay.link/transaction/${hash}` },
        ],
      });
    } catch (err) {
      setPhase({ name: "failed", message: explainTxError(err) });
    }
  }

  const buttonLabel = !isConnected
    ? "Connect wallet"
    : busy
      ? phase.label
      : panel.kind === "loading"
        ? "Quoting…"
        : panel.kind === "missing-key" || chainsNote === "missing"
          ? "Quotes unavailable"
          : panel.kind === "unavailable" || chainsNote === "absent"
            ? "Route not available"
            : "Deposit";

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-end bg-black/60 sm:place-items-center"
      onClick={() => phase.name !== "busy" && setOpen(false)}
    >
      <div
        role="dialog"
        aria-labelledby="deposit-title"
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="deposit-title" className="text-lg font-semibold">
              Deposit
            </h2>
            <p className="mt-1 text-sm text-muted">
              Swap into Elysium USDC. Buys on Polysium spend this token.
            </p>
          </div>
          <button
            type="button"
            className="grid size-10 place-items-center rounded-full hover:bg-surface-2"
            aria-label="Close deposit"
            onClick={() => phase.name !== "busy" && setOpen(false)}
          >
            ×
          </button>
        </div>

        <label className="mt-4 block text-xs text-muted">
          From
          <select
            aria-label="Source chain"
            className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-fg"
            value={source.chainId}
            onChange={(event) => {
              setSourceId(Number(event.target.value));
              setTokenId("native");
              setPhase({ name: "idle" });
            }}
          >
            {depositSources.map((item) => (
              <option key={item.chainId} value={item.chainId}>
                {item.name} · {item.chainId}
                {item.chainId === ELYSIUM_CHAIN_ID ? " · same chain" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block text-xs text-muted">
          Token
          <select
            aria-label="Source token"
            className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-fg"
            value={tokenId}
            onChange={(event) => {
              setTokenId(event.target.value);
              setPhase({ name: "idle" });
            }}
          >
            {source.tokens.map((token) => (
              <option key={token.id} value={token.id}>
                {token.label}
              </option>
            ))}
            <option value="custom">Custom token</option>
          </select>
        </label>
        {tokenId === "custom" ? (
          <label className="mt-3 block text-xs text-muted">
            Token address
            <input
              aria-label="Custom token address"
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              placeholder="0x…"
              className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-fg"
            />
          </label>
        ) : null}

        <label className="mt-3 block text-xs text-muted">
          Amount
          <input
            aria-label="Deposit amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setPhase({ name: "idle" });
            }}
            className="mt-1 h-12 w-full bg-transparent text-right text-3xl font-semibold outline-none tabular-nums"
          />
        </label>

        <QuotePanel panel={panel} source={source} sell={sell} chainsNote={chainsNote} />

        {address ? (
          <p className="mt-3 text-xs text-muted">
            Elysium USDC balance{" "}
            <span className="tabular-nums text-fg">
              {balance.data == null ? "…" : formatBaseUnits(balance.data.toString(), 6)}
            </span>
          </p>
        ) : null}

        <button
          type="button"
          disabled={busy || chainsNote === "absent" || (isConnected && !ready)}
          onClick={() => void deposit()}
          className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink disabled:opacity-50"
        >
          {buttonLabel}
        </button>

        <StatusBlock phase={phase} onReset={() => setPhase({ name: "idle" })} />
        <p className="mt-3 text-center text-xs text-faint">
          {sameChain
            ? "Same-chain swap on Elysium through the 0x Swap API."
            : "Cross-chain quote through the 0x Cross-Chain API. One signature on the source chain."}
        </p>
      </div>
    </div>
  );
}

async function simulateSwap(
  client: NonNullable<ReturnType<typeof usePublicClient>>,
  account: `0x${string}`,
  call: { to: `0x${string}`; data: `0x${string}`; value: bigint },
): Promise<string | null> {
  try {
    await client.call({ account, to: call.to, data: call.data, value: call.value });
    return null;
  } catch (err) {
    return explainTxError(err);
  }
}

async function resetExactAllowance(
  client: NonNullable<ReturnType<typeof usePublicClient>>,
  write: (args: {
    chainId: number;
    address: `0x${string}`;
    abi: typeof erc20Abi;
    functionName: "approve";
    args: readonly [`0x${string}`, bigint];
  }) => Promise<`0x${string}`>,
  chainId: number,
  token: `0x${string}`,
  spender: `0x${string}`,
  previous: bigint,
) {
  const zeroHash = await write({
    chainId,
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [spender, 0n],
  });
  const zeroReceipt = await client.waitForTransactionReceipt({ hash: zeroHash });
  if (zeroReceipt.status !== "success" || previous === 0n) return;
  const restoreHash = await write({
    chainId,
    address: token,
    abi: erc20Abi,
    functionName: "approve",
    args: [spender, previous],
  });
  await client.waitForTransactionReceipt({ hash: restoreHash });
}

function stableSell(sell: DepositToken) {
  const token = sell.address.toLowerCase();
  return (
    sell.decimals === 6 &&
    (sell.id === "usdc" ||
      token === ELYSIUM_USDC.toLowerCase() ||
      stableAddresses.some((item) => item.toLowerCase() === token))
  );
}

function previewPanel(view: QuoteView, sell: DepositToken): Panel {
  if (view.minBuyAmount == null) return { kind: "error", message: "Quote did not include minBuyAmount." };
  if (!slippageAllows(BigInt(view.buyAmount), BigInt(view.minBuyAmount), 100)) {
    return { kind: "error", message: "Quote minimum is below the 1% slippage you set." };
  }
  const bps = stableImpactBps(stableSell(sell), BigInt(view.sellAmount), BigInt(view.buyAmount));
  const band = bps == null ? "ok" : impactBand(bps);
  if (band === "block") return { kind: "error", message: "Price impact is above 10%." };
  return {
    kind: "quote",
    view,
    warning: band === "warn" && bps != null ? `Price impact ${(bps / 100).toFixed(2)}%. Above 3%.` : undefined,
  };
}

function quoteParams(
  source: DepositSource,
  sell: DepositToken,
  units: string,
  taker: `0x${string}` | undefined,
  firm: boolean,
): Record<string, string | undefined> {
  if (source.chainId === ELYSIUM_CHAIN_ID) {
    return {
      chainId: String(ELYSIUM_CHAIN_ID),
      buyToken: ELYSIUM_USDC,
      sellToken: sell.address,
      sellAmount: units,
      taker: firm ? taker : undefined,
      recipient: firm ? taker : undefined,
      slippageBps: SLIPPAGE_BPS,
    };
  }
  return {
    originChain: String(source.chainId),
    destinationChain: String(ELYSIUM_CHAIN_ID),
    sellToken: sell.address,
    buyToken: ELYSIUM_USDC,
    sellAmount: units,
    originAddress: taker,
    destinationAddress: taker,
    sortQuotesBy: "price",
    maxNumQuotes: "1",
    slippageBps: SLIPPAGE_BPS,
  };
}

function parseAmount(
  raw: string,
  decimals: number | null,
  decimalsFailed: boolean,
): { ok: true; units: string } | { ok: false; message: string } | null {
  const text = raw.trim();
  if (!text) return null;
  if (decimalsFailed) return { ok: false, message: "Could not read this token's decimals." };
  if (decimals == null) return { ok: false, message: "Reading token decimals…" };
  if (text.startsWith("-") || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text))
    return { ok: false, message: "Enter a positive amount." };
  const places = text.split(".")[1]?.length ?? 0;
  if (places > decimals) return { ok: false, message: `This token uses ${decimals} decimals.` };
  try {
    const units = parseUnits(text, decimals);
    if (units <= 0n) return { ok: false, message: "Enter a positive amount." };
    return { ok: true, units: units.toString() };
  } catch {
    return { ok: false, message: "Enter a positive amount." };
  }
}

function QuotePanel({
  panel,
  source,
  sell,
  chainsNote,
}: {
  panel: Panel;
  source: DepositSource;
  sell: DepositToken | null;
  chainsNote: "unknown" | "ok" | "absent" | "missing";
}) {
  if (chainsNote === "absent") {
    return <p className="mt-4 text-sm font-semibold text-down">Route not available</p>;
  }
  if (panel.kind === "idle")
    return <p className="mt-4 text-sm text-muted">Enter an amount to request a quote.</p>;
  if (panel.kind === "loading")
    return <p className="mt-4 text-sm text-muted">Requesting a quote…</p>;
  if (panel.kind === "unavailable")
    return <p className="mt-4 text-sm font-semibold text-down">Route not available</p>;
  if (panel.kind === "missing-key")
    return <p className="mt-4 text-sm text-down">ZEROX_API_KEY is not set on the server.</p>;
  if (panel.kind === "error") return <p className="mt-4 text-sm text-down">{panel.message}</p>;
  const view = panel.view;
  const eta = formatEta(view.etaSeconds);
  return (
    <div className="mt-4 rounded-xl border border-line bg-bg p-3 text-sm">
      <p className="text-xs text-muted">
        {view.sameChain ? "Indicative price" : "Quote"} · you receive
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        {formatBaseUnits(view.buyAmount, 6)} USDC
      </p>
      {view.minBuyAmount ? (
        <p className="mt-1 text-xs text-muted">
          Minimum {formatBaseUnits(view.minBuyAmount, 6)} USDC
        </p>
      ) : null}
      {view.fees.length ? (
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {view.fees.map((fee) => (
            <li key={`${fee.label}-${fee.token}`}>{feeLine(fee, source, sell)}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted">No fee amounts were listed on this quote.</p>
      )}
      {view.networkFeeWei ? (
        <p className="mt-1 text-xs text-muted">
          Network fee {formatBaseUnits(view.networkFeeWei, 18)} {source.nativeSymbol}
        </p>
      ) : null}
      {eta ? (
        <p className="mt-1 text-xs text-muted">{eta}</p>
      ) : view.sameChain ? (
        <p className="mt-1 text-xs text-muted">Same-chain swap. No bridge time.</p>
      ) : (
        <p className="mt-1 text-xs text-muted">ETA was not included.</p>
      )}
      {panel.warning ? <p className="mt-2 text-xs font-semibold text-down">{panel.warning}</p> : null}
      <p className="mt-2 text-xs text-faint">
        Requested slippage 100 bps. The wallet only signs a pinned 0x AllowanceHolder, Settler, or
        BridgeSettler call that pays this address.
      </p>
    </div>
  );
}

function StatusBlock({ phase, onReset }: { phase: Phase; onReset: () => void }) {
  if (phase.name === "idle" || phase.name === "busy") return null;
  return (
    <div className="mt-3 rounded-xl border border-line bg-bg p-3 text-sm">
      <p className={phase.name === "done" ? "font-semibold text-fg" : "text-down"}>
        {phase.name === "done" ? "Swap submitted" : phase.message}
      </p>
      {(phase.name === "done" ? phase.links : (phase.links ?? [])).map((link) => (
        <a
          key={link.href}
          className="mt-2 block text-sm font-semibold underline"
          href={link.href}
          target="_blank"
          rel="noreferrer"
        >
          {link.label}
        </a>
      ))}
      {phase.name === "failed" && phase.hash ? (
        <p className="mt-2 break-all text-xs text-muted">{phase.hash}</p>
      ) : null}
      <button type="button" className="mt-3 text-xs font-semibold underline" onClick={onReset}>
        New quote
      </button>
    </div>
  );
}

function linksFor(
  originChainId: number,
  originHash: string,
  transactions: { chainId: number; chain: string; txHash: string | null }[],
): { label: string; href: string }[] {
  const links: { label: string; href: string }[] = [];
  const originHref = txLink(originChainId, originHash);
  if (originHref) links.push({ label: "Source transaction", href: originHref });
  links.push({ label: "0x status via Relay", href: `https://relay.link/transaction/${originHash}` });
  for (const tx of transactions) {
    if (!tx.txHash || tx.txHash.toLowerCase() === originHash.toLowerCase()) continue;
    const href = txLink(tx.chainId, tx.txHash);
    links.push({
      label: tx.chainId === ELYSIUM_CHAIN_ID ? "Elysium transaction" : `${tx.chain} transaction`,
      href: href || "",
    });
  }
  return links.filter((link) => link.href);
}
