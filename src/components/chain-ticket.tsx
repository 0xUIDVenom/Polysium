import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { erc20Abi, formatUnits, parseEventLogs, type TransactionReceipt } from "viem";
import { useAccount, useBalance, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import type { Market } from "@/lib/markets";
import { activeChain, COLLATERAL_SYMBOL, exchangeAddress, quoteAddress, swapHelperAddress } from "@/lib/chains";
import { minAfterSlippage } from "@/lib/outcome-side";
import { exchangeAbi } from "@/lib/exchange-abi";
import { useConnectDialog } from "@/lib/connect";
import { useDepositDialog } from "@/lib/deposit";
import { explainTxError, parseTradeAmount, txUrl } from "@/lib/tx";
import { hashQueryKey } from "@/lib/query-key";
import { centsFromFill, formatUnitsTrim, formatUsd, shortWallet } from "@/lib/trade-format";
import { buyQuoteLine, impactPercent, quoteBuyFromReserves } from "@/lib/amm-quote";
import { settleTrade, tradeSuccessCopy, type TradeFill } from "@/lib/trade-feedback";
import { publishOwnTrade } from "@/lib/recent-trades";
import {
  DEFAULT_SWAP_FEE_BPS,
  HELPER_STORE,
  SPOT_HYPE,
  SWAP_POOL_ID,
  SWAP_ROUTER,
  SWAP_QUOTER,
  SWAP_USDC,
  feeOf,
  grossForInvestment,
  hypeSlippageWarns,
  impactWarns,
  maxHypeIn,
  poolKey,
  priceImpactBps,
  quoterAbi,
  readStoredAddress,
  hypeSwapAbi,
} from "@/lib/swap-route";

const chips = [1, 5, 10, 100];

function shortAddr(value: string) {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

function trimAmount(value: string, digits: number) {
  const [whole, frac = ""] = value.split(".");
  if (!frac) return whole;
  const cut = frac.slice(0, digits).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : whole;
}

function tradedFill(receipt: TransactionReceipt) {
  try {
    const logs = parseEventLogs({ abi: exchangeAbi, eventName: "Traded", logs: receipt.logs });
    const last = logs.at(-1);
    if (!last || last.args.shares == null || last.args.collateral == null) return null;
    return { shares: last.args.shares, collateral: last.args.collateral, priceWad: last.args.priceWad ?? 0n };
  } catch {
    return null;
  }
}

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
  const setDepositOpen = useDepositDialog((s) => s.setOpen);
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const seededAmount = useRef(false);
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [slippage, setSlippage] = useState("3");
  const [hypeSlippage, setHypeSlippage] = useState("0.5");
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<"idle" | "wallet" | "confirming" | "done">("idle");
  const [doneLabel, setDoneLabel] = useState("");
  const [notice, setNotice] = useState<{ title: string; detail: string; url: string } | null>(null);
  const [positionShares, setPositionShares] = useState<bigint | null>(null);
  const [balanceOverride, setBalanceOverride] = useState<bigint | null>(null);
  const [savedHelper, setSavedHelper] = useState<`0x${string}` | "">("");
  const [awaitingBuy, setAwaitingBuy] = useState(false);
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
    chainId: activeChain.id,
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && quoteAddress) },
  });
  const allowance = useReadContract({
    address: quoteAddress || undefined,
    abi: erc20Abi,
    functionName: "allowance",
    chainId: activeChain.id,
    args: address && exchangeAddress ? [address, exchangeAddress] : undefined,
    query: { enabled: Boolean(address && quoteAddress && exchangeAddress) },
  });
  const quoted = useReadContract({
    address: exchangeAddress || undefined,
    abi: exchangeAbi,
    functionName: tab === "buy" ? "quoteBuy" : "quoteSell",
    chainId: activeChain.id,
    args: units != null && market.onchainId != null ? [BigInt(market.onchainId), index, units] : undefined,
    query: { enabled: Boolean(units != null && exchangeAddress && market.onchainId != null && !closed) },
  });
  const board = useReadContract({
    address: exchangeAddress || undefined,
    abi: exchangeAbi,
    functionName: "outcomeBoard",
    chainId: activeChain.id,
    args: market.onchainId != null ? [BigInt(market.onchainId), address ?? "0x0000000000000000000000000000000000000000"] : undefined,
    query: { enabled: Boolean(exchangeAddress && market.onchainId != null) },
  });

  useEffect(() => {
    setSavedHelper(readStoredAddress(HELPER_STORE));
  }, []);
  useEffect(() => {
    if (seededAmount.current || balance.data == null) return;
    seededAmount.current = true;
    if (balance.data > 0n) setAmount("10");
  }, [balance.data]);
  useEffect(() => {
    setAwaitingBuy(false);
  }, [amount, outcome?.id]);
  useEffect(() => {
    setPositionShares(null);
  }, [outcome?.shares, outcome?.id]);
  useEffect(() => {
    setBalanceOverride(null);
  }, [balance.data]);
  useEffect(() => {
    if (phase !== "done") return;
    const id = window.setTimeout(() => setPhase("idle"), 2500);
    return () => window.clearTimeout(id);
  }, [phase]);
  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 12000);
    return () => window.clearTimeout(id);
  }, [notice]);
  const helperAddress = swapHelperAddress || savedHelper;
  const routeLive = activeChain.id === 99901 && quoteAddress.toLowerCase() === SWAP_USDC.toLowerCase();
  const native = useBalance({
    address,
    chainId: activeChain.id,
    query: { enabled: Boolean(address && routeLive) },
  });
  const feeRead = useReadContract({
    address: helperAddress || undefined,
    abi: hypeSwapAbi,
    functionName: "feeBps",
    chainId: activeChain.id,
    query: { enabled: Boolean(helperAddress && routeLive) },
  });
  const feeBps = feeRead.data == null ? DEFAULT_SWAP_FEE_BPS : BigInt(feeRead.data);
  const gross = units != null ? grossForInvestment(units, feeBps) : undefined;
  const spendable = balanceOverride ?? balance.data;
  const overBalance = tab === "buy" && units != null && spendable != null && units > spendable;
  const swapWanted = tab === "buy" && overBalance && routeLive && !closed;
  const hypeQuote = useReadContract({
    address: SWAP_QUOTER,
    abi: quoterAbi,
    chainId: activeChain.id,
    functionName: "quoteExactOutputSingle",
    args: [
      {
        poolKey,
        zeroForOne: true,
        exactAmount: gross ?? 0n,
        hookData: "0x",
      },
    ],
    query: { enabled: Boolean(swapWanted && gross != null && gross > 0n && gross <= (1n << 128n) - 1n) },
  });
  const spotQuote = useReadContract({
    address: SWAP_QUOTER,
    abi: quoterAbi,
    chainId: activeChain.id,
    functionName: "quoteExactInputSingle",
    args: [
      {
        poolKey,
        zeroForOne: true,
        exactAmount: SPOT_HYPE,
        hookData: "0x",
      },
    ],
    query: { enabled: Boolean(swapWanted) },
  });

  const held = outcome?.shares ?? 0n;
  const shownShares = positionShares ?? held;
  const shownBalance = balanceOverride ?? balance.data;
  const needsApprove = tab === "buy" && units != null && (allowance.data == null || allowance.data < units) && !swapWanted;
  const overShares = tab === "sell" && units != null && units > shownShares;
  const quotedHype = hypeQuote.data == null ? undefined : (hypeQuote.data as readonly bigint[])[0];
  const spotOut = spotQuote.data == null ? undefined : (spotQuote.data as readonly bigint[])[0];
  const hypeMax = quotedHype != null ? maxHypeIn(quotedHype, hypeSlippage) : undefined;
  const impact = quotedHype != null && gross != null && spotOut != null ? priceImpactBps(SPOT_HYPE, spotOut, quotedHype, gross) : null;
  const impactHigh = impact != null && impactWarns(impact);
  const hypeSlipHigh = hypeSlippageWarns(hypeSlippage);
  const hypeBalance = native.data?.value;
  const enoughHype = hypeMax != null && hypeBalance != null && hypeBalance >= hypeMax;
  const stepTwo = awaitingBuy && !overBalance && parsed.ok;
  const canSwap = Boolean(
    swapWanted && !stepTwo && helperAddress && enoughHype && gross != null && !hypeQuote.isError,
  );
  const amountMessage = !amount.trim()
    ? null
    : !parsed.ok
      ? parsed.message
      : overShares
      ? "Not enough shares."
      : swapWanted && hypeQuote.isError
        ? "The pool cannot fill this size."
        : swapWanted && hypeBalance != null && hypeMax != null && !enoughHype
          ? "Not enough HYPE to swap."
          : overBalance && !swapWanted
            ? "Insufficient balance."
            : null;

  const pool = board.data?.[3];
  const spotWad = board.data?.[1]?.[index];
  const localBuy = tab === "buy" && parsed.ok && pool ? quoteBuyFromReserves(pool, index, parsed.units) : null;
  const chainBuy = tab === "buy" && typeof quoted.data === "bigint" ? quoted.data : null;
  const buyShares = chainBuy ?? localBuy;
  let quoteLine = "Enter an amount to see the quote.";
  if (parsed.ok && tab === "buy" && buyShares != null) {
    quoteLine = buyQuoteLine({ shares: buyShares, investment: parsed.units, spotWad, symbol: COLLATERAL_SYMBOL });
  } else if (parsed.ok && quoted.data != null && tab === "sell") {
    const row = quoted.data as readonly [bigint, bigint, bigint];
    const impact = spotWad != null ? impactPercent(row[2], parsed.units, spotWad) : null;
    quoteLine = `You receive ${formatUnits(row[2], 6)} ${COLLATERAL_SYMBOL} · fee ${formatUnits(row[1], 6)}${impact ? ` · impact ${impact}` : ""}`;
  } else if (parsed.ok && quoted.isError && buyShares == null) {
    quoteLine = "Quote unavailable.";
  }

  async function ensureChain() {
    if (chainId !== activeChain.id) await switchChainAsync({ chainId: activeChain.id });
  }

  async function send(
    addressTo: `0x${string}`,
    abi: typeof exchangeAbi | typeof erc20Abi | typeof hypeSwapAbi,
    functionName: string,
    args: readonly unknown[],
    value?: bigint,
  ) {
    if (!client) throw new Error("No RPC client.");
    setPhase("wallet");
    const simulation = await client.simulateContract({
      address: addressTo,
      abi,
      functionName,
      args,
      value,
      account: address,
      chain: activeChain,
    } as never);
    const hash = await writeContractAsync(simulation.request);
    setPhase("confirming");
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      const error = new Error("The transaction reverted.");
      (error as Error & { hash?: string }).hash = hash;
      throw error;
    }
    return { hash, fill: tradedFill(receipt) };
  }

  async function refreshSpend() {
    await allowance.refetch();
    await balance.refetch();
    await quoted.refetch();
    await board.refetch();
    await queryClient.invalidateQueries({ queryKey: ["polysium-board"] });
    await queryClient.invalidateQueries({ queryKey: ["last-trades"] });
    await queryClient.invalidateQueries({
      predicate: (query) => {
        // Wagmi keys keep bigint args. JSON.stringify throws "Do not know how to serialize a BigInt".
        const key = hashQueryKey(query.queryKey);
        return key.includes("allowance") || key.includes("balanceOf") || key.includes("outcomeBoard");
      },
    });
  }

  function showSuccess(title: string, detail: string, hash: `0x${string}`, toastId: string | number) {
    const url = txUrl(hash);
    setNotice({ title, detail, url });
    toast.success(title, {
      id: toastId,
      description: detail,
      duration: 8000,
      action: { label: "View", onClick: () => window.open(url, "_blank", "noopener") },
    });
  }

  async function finishFill(fill: TradeFill, hash: `0x${string}`, toastId: string | number, label: string) {
    const settled = await settleTrade(
      "success",
      () => {
        const copy = tradeSuccessCopy(fill);
        showSuccess(copy.title, copy.detail, hash, toastId);
        setDoneLabel(label);
        setPhase("done");
        if (fill.kind === "buy" || fill.kind === "sell") {
          setAmount("");
          setPositionShares(fill.kind === "buy" ? held + fill.shares : held > fill.shares ? held - fill.shares : 0n);
          if (spendable != null) setBalanceOverride(fill.kind === "buy" ? spendable - fill.quote : spendable + fill.quote);
          if (address && market.onchainId != null) {
            publishOwnTrade({
              tx: hash,
              marketId: String(market.onchainId),
              wallet: shortWallet(address),
              action: fill.kind === "buy" ? "Bought" : "Sold",
              outcome: fill.outcome,
              amount: formatUsd(fill.quote),
              cents: centsFromFill(fill.quote, fill.shares),
              url: txUrl(hash),
            });
          }
        }
        return copy;
      },
      () => refreshSpend(),
    );
    return settled.ok;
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
    if (!parsed.ok || overShares || (overBalance && !canSwap && !stepTwo)) return;
    setBusy(true);
    setPhase("wallet");
    const pending = toast.loading(
      canSwap ? "Swapping HYPE to USDC" : needsApprove ? "Approving collateral" : tab === "buy" ? "Buying" : "Selling",
    );
    try {
      await ensureChain();
      if (canSwap && helperAddress && gross != null && hypeMax != null) {
        const deadline = BigInt(Math.floor(Date.now() / 1000) + 10 * 60);
        const { hash } = await send(helperAddress, hypeSwapAbi, "swap", [gross, deadline], hypeMax);
        setAwaitingBuy(true);
        await settleTrade(
          "success",
          () => {
            showSuccess("USDC is in your wallet", "Approve if needed, then buy.", hash, pending);
            setDoneLabel("USDC ready");
            setPhase("done");
          },
          () => refreshSpend(),
        );
        return;
      }
      if (tab === "buy" && needsApprove) {
        const { hash } = await send(quoteAddress, erc20Abi, "approve", [exchangeAddress, parsed.units]);
        await settleTrade(
          "success",
          () => {
            showSuccess(`Approved ${amount} ${COLLATERAL_SYMBOL}`, "Click Buy to place the order.", hash, pending);
            setDoneLabel("Approved");
            setPhase("done");
          },
          () => refreshSpend(),
        );
        return;
      }
      if (tab === "buy") {
        const shares = (await client!.readContract({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "quoteBuy",
          args: [BigInt(market.onchainId), index, parsed.units],
        })) as bigint;
        const sent = await send(exchangeAddress, exchangeAbi, "buy", [
          BigInt(market.onchainId),
          index,
          parsed.units,
          minAfterSlippage(shares, slippage),
        ]);
        setAwaitingBuy(false);
        await finishFill(
          { kind: "buy", outcome: outcome.name, shares: sent.fill?.shares ?? shares, quote: sent.fill?.collateral ?? parsed.units },
          sent.hash,
          pending,
          "Bought",
        );
      } else {
        const row = (await client!.readContract({
          address: exchangeAddress,
          abi: exchangeAbi,
          functionName: "quoteSell",
          args: [BigInt(market.onchainId), index, parsed.units],
        })) as readonly [bigint, bigint, bigint];
        const sent = await send(exchangeAddress, exchangeAbi, "sell", [
          BigInt(market.onchainId),
          index,
          parsed.units,
          minAfterSlippage(row[2], slippage),
        ]);
        await finishFill(
          { kind: "sell", outcome: outcome.name, shares: sent.fill?.shares ?? parsed.units, quote: sent.fill?.collateral ?? row[2] },
          sent.hash,
          pending,
          "Sold",
        );
      }
    } catch (err) {
      setPhase("idle");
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
      : canSwap
          ? "1. Swap HYPE to USDC"
          : (swapWanted || awaitingBuy) && !helperAddress
            ? "Helper not deployed"
            : stepTwo && needsApprove
              ? "2. Approve USDC"
              : stepTwo
                ? "2. Buy"
                : needsApprove
              ? "Approve"
              : tab === "buy"
                ? "Buy"
                : "Sell";
  const actionLabel = phase === "wallet" ? "Confirm in wallet..." : phase === "confirming" ? "Confirming..." : phase === "done" ? doneLabel : label;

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
      <p className="mt-2 text-right text-sm font-semibold text-fg">Your position: {formatUnitsTrim(shownShares, 6)} shares</p>
      <p className={`text-right text-xs ${amountMessage ? "text-down" : "text-faint"}`}>
        {amountMessage ??
          (shownBalance != null
            ? `Balance ${formatUsd(shownBalance)} · implied ${Math.round(outcome?.price ?? 0)}¢`
            : `Implied ${Math.round(outcome?.price ?? 0)}¢`)}
      </p>
      <p className="mt-2 text-right text-xs text-muted">{quoteLine}</p>
      {swapWanted || awaitingBuy ? (
        <div className="mt-3 rounded-xl border border-line bg-bg p-3 text-xs leading-relaxed text-muted">
          <p className="font-semibold text-fg">Two steps. The buy uses your wallet.</p>
          <ol className="mt-2 space-y-1">
            <li className={stepTwo ? "text-faint" : "font-semibold text-fg"}>1. Swap HYPE to USDC</li>
            <li className={stepTwo ? "font-semibold text-fg" : "text-faint"}>2. Approve if needed, then buy</li>
          </ol>
          <p className="mt-2">Uniswap v4 · native HYPE/USDC · 0.30% · no hook</p>
          <p>
            Router {shortAddr(SWAP_ROUTER)} · pool {shortAddr(SWAP_POOL_ID)}
          </p>
          {quotedHype != null && gross != null && hypeMax != null ? (
            <>
              <p className="mt-2 text-fg">
                Quote {trimAmount(formatUnits(quotedHype, 18), 6)} HYPE → {trimAmount(formatUnits(gross, 6), 4)} USDC
              </p>
              <p>
                Fee {(Number(feeBps) / 100).toFixed(2)}% · {trimAmount(formatUnits(feeOf(gross, feeBps), 6), 4)} USDC to
                the protocol reserve
              </p>
              <p>
                Minimum received {trimAmount(formatUnits(gross - feeOf(gross, feeBps), 6), 4)} USDC in your wallet
              </p>
              <p>You send up to {trimAmount(formatUnits(hypeMax, 18), 6)} HYPE · deadline 10 minutes</p>
              <p className={impactHigh ? "mt-2 font-semibold text-down" : "mt-2"}>
                Price impact {impact == null ? "…" : `${(Number(impact) / 100).toFixed(2)}%`}
                {impactHigh ? ". This pool is about $25–30k deep. Impact above 1% moves the price." : ""}
              </p>
            </>
          ) : (
            <p className="mt-2">{hypeQuote.isError ? "The pool cannot fill this size." : "Quoting the pool…"}</p>
          )}
          <label className="mt-3 flex items-center justify-between gap-3">
            HYPE slippage
            <span className="inline-flex items-center gap-1">
              <input
                aria-label="HYPE slippage percent"
                inputMode="decimal"
                value={hypeSlippage}
                onChange={(event) => setHypeSlippage(event.target.value)}
                className="h-8 w-16 rounded-lg border border-line bg-surface px-2 text-right text-sm text-fg"
              />
              <span>% default 0.5</span>
            </span>
          </label>
          {hypeSlipHigh ? (
            <p className="mt-2 font-semibold text-down">HYPE slippage above 2% can fill at a much worse price.</p>
          ) : null}
          {!helperAddress ? (
            <p className="mt-2">The owner deploys HypeSwap from the admin page before this button can send.</p>
          ) : null}
        </div>
      ) : null}
      <label className="mt-3 block text-xs text-muted">
        <span className="flex items-center justify-between gap-3">
          <span>Slippage</span>
          <span className="inline-flex items-center gap-1">
            <input
              aria-label="Slippage percent"
              inputMode="decimal"
              value={slippage}
              onChange={(event) => setSlippage(event.target.value)}
              className="h-8 w-16 rounded-lg border border-line bg-surface px-2 text-right text-sm text-fg"
            />
            <span>%</span>
          </span>
        </span>
        <span className="mt-1 block text-right text-faint">0.5 to 10, default 3</span>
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
      {notice ? (
        <div role="status" className="trade-pop mt-3 flex gap-3 rounded-xl border border-up/40 bg-up/10 p-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-up text-lg text-yes-fg">✓</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-fg">{notice.title}</p>
            <p className="mt-1 text-xs text-muted">{notice.detail}</p>
            <a href={notice.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center text-xs font-semibold text-glow">
              View transaction
            </a>
          </div>
        </div>
      ) : null}
      {tab === "buy" && balance.data === 0n ? (
        <p className="mt-4 text-center text-xs text-muted">
          No {COLLATERAL_SYMBOL} in this wallet.{" "}
          <button type="button" className="font-semibold text-fg underline" onClick={() => setDepositOpen(true)}>
            Deposit
          </button>
        </p>
      ) : null}
      <button
        disabled={busy || closed || (isConnected && (!parsed.ok || Boolean(amountMessage) || (swapWanted && !canSwap && !stepTwo)))}
        onClick={() => {
          if (!isConnected) setConnectOpen(true);
          else void submit();
        }}
        className={`mt-4 h-12 w-full rounded-lg text-sm font-semibold text-primary-ink disabled:opacity-50 ${phase === "done" ? "bg-up" : "bg-primary"}`}
      >
        {actionLabel}
      </button>
      <p className="mt-3 text-center text-xs text-faint">
        {swapWanted || awaitingBuy
          ? "Step 1 swaps HYPE into your wallet. Step 2 buys from that wallet."
          : `Approve the exact amount, then click Buy. Gas is HYPE on ${activeChain.name}.`}
      </p>
    </aside>
  );
}

export function RedeemButton({
  marketId,
  outcome = "shares",
  shares = 0n,
}: {
  marketId: number;
  outcome?: string;
  shares?: bigint;
}) {
  const { address, isConnected } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: activeChain.id });
  const queryClient = useQueryClient();
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const { chainId } = useAccount();
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<"idle" | "wallet" | "confirming" | "done">("idle");

  async function redeem() {
    if (!exchangeAddress) return;
    if (!isConnected || !address || !client) {
      setConnectOpen(true);
      return;
    }
    setBusy(true);
    setPhase("wallet");
    const pending = toast.loading("Redeeming");
    try {
      if (chainId !== activeChain.id) await switchChainAsync({ chainId: activeChain.id });
      setPhase("wallet");
      const simulation = await client.simulateContract({
        address: exchangeAddress,
        abi: exchangeAbi,
        functionName: "redeem",
        args: [BigInt(marketId)],
        account: address,
      });
      const hash = await writeContractAsync(simulation.request);
      setPhase("confirming");
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        setPhase("idle");
        toastTx(pending, "The transaction reverted.", hash, false);
        return;
      }
      const net = typeof simulation.result === "bigint" ? simulation.result : 0n;
      await settleTrade(
        "success",
        () => {
          const copy = tradeSuccessCopy({ kind: "redeem", outcome, shares, quote: net });
          toast.success(copy.title, {
            id: pending,
            description: copy.detail,
            duration: 8000,
            action: { label: "View", onClick: () => window.open(txUrl(hash), "_blank", "noopener") },
          });
          setPhase("done");
        },
        async () => {
          await queryClient.invalidateQueries({ queryKey: ["polysium-board"] });
          await queryClient.invalidateQueries({
            predicate: (query) => hashQueryKey(query.queryKey).includes("balanceOf"),
          });
        },
      );
    } catch (err) {
      setPhase("idle");
      toast.error(explainTxError(err), { id: pending });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      disabled={busy}
      onClick={() => void redeem()}
      className={`min-h-11 rounded-lg px-3 text-xs font-semibold text-primary-ink disabled:opacity-50 ${phase === "done" ? "bg-up" : "bg-primary"}`}
    >
      {phase === "wallet" ? "Confirm in wallet..." : phase === "confirming" ? "Confirming..." : phase === "done" ? "Redeemed" : "Redeem"}
    </button>
  );
}
