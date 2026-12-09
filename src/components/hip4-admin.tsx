import { useEffect, useMemo, useState } from "react";
import { encodeFunctionData, type Address, type Hash, createPublicClient, http } from "viem";
import mirrorsFile from "../../deployments/hip4-mirrors.json";
import { elysium } from "@/lib/chains";
import { LAUNCH_USDC } from "@/lib/admin-deploy";
import {
  HIP4_CAP,
  HIP4_SEED,
  closeMarketAllowed,
  descriptionFromRules,
  mapSettlement,
  resolveGuards,
  settledDescription,
  settledFraction,
  showCloseMarket,
  type CreateMarketParams,
  type Hip4MirrorRecord,
} from "@/lib/hip4";

const committed = mirrorsFile as Hip4MirrorRecord[];
const reader = createPublicClient({ chain: elysium, transport: http(elysium.rpcUrls.default.http[0]) });

const erc20Abi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

const exchangeAbi = [
  {
    type: "function",
    name: "createMarket",
    stateMutability: "nonpayable",
    inputs: [
      { name: "question", type: "string" },
      { name: "marketRules", type: "string" },
      { name: "category", type: "string" },
      { name: "tag", type: "string" },
      { name: "outcomes", type: "string[]" },
      { name: "scalar", type: "bool" },
      { name: "endTime", type: "uint64" },
      { name: "resolver", type: "address" },
      { name: "feeBps", type: "uint16" },
      { name: "deployerFeeBps", type: "uint16" },
      { name: "seed", type: "uint256" },
      { name: "cap", type: "uint256" },
      { name: "resolutionSource", type: "string" },
      { name: "openingPriceWad", type: "uint256" },
    ],
    outputs: [{ name: "id", type: "uint256" }],
  },
  {
    type: "function",
    name: "settle",
    stateMutability: "nonpayable",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "winner", type: "uint8" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "settleScalar",
    stateMutability: "nonpayable",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "fraction", type: "uint32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "voidMarket",
    stateMutability: "nonpayable",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "closeMarket",
    stateMutability: "nonpayable",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "marketCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "summary",
    stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      {
        name: "s",
        type: "tuple",
        components: [
          { name: "question", type: "string" },
          { name: "category", type: "string" },
          { name: "tag", type: "string" },
          { name: "rules", type: "string" },
          { name: "endTime", type: "uint64" },
          { name: "settledAt", type: "uint64" },
          { name: "volume", type: "uint256" },
          { name: "collateral", type: "uint256" },
          { name: "settleFraction", type: "uint32" },
          { name: "feeBps", type: "uint16" },
          { name: "outcomeCount", type: "uint8" },
          { name: "status", type: "uint8" },
          { name: "winner", type: "uint8" },
          { name: "scalar", type: "bool" },
          { name: "resolver", type: "address" },
          { name: "resolutionSource", type: "string" },
          { name: "marketCap", type: "uint256" },
        ],
      },
    ],
  },
] as const;

type LiveBody = {
  ok: true;
  outcomes?: CreateMarketParams[];
  quotes: Record<string, { yesMid: string; cents: number }>;
  settlements: Record<string, unknown>;
};

type ChainView = { endTime: number; scalar: boolean; rules: string; blockTime: number };

type Send = (label: string, to: Address, data: `0x${string}`) => Promise<{ transactionHash: Hash } | null>;

function createCalldata(exchange: Address, resolver: Address, market: CreateMarketParams) {
  const approve = encodeFunctionData({
    abi: erc20Abi,
    functionName: "approve",
    args: [exchange, HIP4_SEED],
  });
  const create = encodeFunctionData({
    abi: exchangeAbi,
    functionName: "createMarket",
    args: [
      market.question,
      market.marketRules,
      market.category,
      market.tag,
      market.outcomes,
      market.scalar,
      BigInt(market.endTime),
      resolver,
      0,
      0,
      HIP4_SEED,
      HIP4_CAP,
      market.resolutionSource,
      BigInt(market.openingPriceWad),
    ],
  });
  return { approve, create };
}

function actionCalldata(id: bigint, action: ReturnType<typeof mapSettlement>): `0x${string}` {
  if (action.kind === "settle") {
    return encodeFunctionData({ abi: exchangeAbi, functionName: "settle", args: [id, action.winner] });
  }
  if (action.kind === "settleScalar") {
    return encodeFunctionData({ abi: exchangeAbi, functionName: "settleScalar", args: [id, action.fraction] });
  }
  return encodeFunctionData({ abi: exchangeAbi, functionName: "voidMarket", args: [id] });
}

export function Hip4Admin({
  account,
  canSign,
  busy,
  exchange,
  send,
}: {
  account: string;
  canSign: boolean;
  busy: string;
  exchange: string;
  send: Send;
}) {
  const [live, setLive] = useState<LiveBody | { ok: false } | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [created, setCreated] = useState<Record<number, { id: number; description: string; kind: CreateMarketParams["kind"] }>>({});
  const [resolveId, setResolveId] = useState<number | null>(null);
  const [settledBody, setSettledBody] = useState<LiveBody | { ok: false } | null>(null);
  const [chain, setChain] = useState<ChainView | null>(null);

  async function loadList() {
    setLive(null);
    try {
      const response = await fetch("/api/hip4?list=1");
      const body = (await response.json()) as LiveBody | { ok: false };
      setLive(body?.ok === true && Array.isArray(body.outcomes) ? body : { ok: false });
    } catch {
      setLive({ ok: false });
    }
  }

  useEffect(() => {
    void loadList();
  }, []);

  const outcomes = live && live.ok ? (live.outcomes ?? []) : [];
  const selected = outcomes.find((row) => row.hlOutcome === picked) ?? outcomes[0] ?? null;
  const exchangeAddress = /^0x[a-fA-F0-9]{40}$/.test(exchange) ? (exchange as Address) : null;
  const resolver = /^0x[a-fA-F0-9]{40}$/.test(account) ? (account as Address) : null;
  const calls = exchangeAddress && resolver && selected ? createCalldata(exchangeAddress, resolver, selected) : null;
  const registry = useMemo(() => {
    const rows = new Map<number, Hip4MirrorRecord>();
    for (const row of committed) rows.set(row.hlOutcome, row);
    return rows;
  }, []);

  const resolvable = [
    ...committed.filter((row) => row.polysiumId != null),
    ...Object.entries(created).map(([hl, row]) => {
      const known = registry.get(Number(hl));
      return {
        hlOutcome: Number(hl),
        polysiumId: row.id,
        descriptionSnapshot: known?.descriptionSnapshot || row.description,
        venue: known?.venue ?? null,
        kind: known?.kind ?? row.kind,
        mirroredAt: known?.mirroredAt ?? "",
      } satisfies Hip4MirrorRecord;
    }),
  ];
  const uniqueResolvable = [...new Map(resolvable.map((row) => [row.hlOutcome, row])).values()];
  const target = uniqueResolvable.find((row) => row.hlOutcome === resolveId) ?? uniqueResolvable[0] ?? null;

  async function readChain(id: number) {
    if (!exchangeAddress) return;
    const [summary, block] = await Promise.all([
      reader.readContract({ address: exchangeAddress, abi: exchangeAbi, functionName: "summary", args: [BigInt(id)] }),
      reader.getBlock(),
    ]);
    setChain({
      endTime: Number(summary.endTime),
      scalar: summary.scalar,
      rules: summary.rules,
      blockTime: Number(block.timestamp),
    });
  }

  useEffect(() => {
    if (!target?.polysiumId && target?.polysiumId !== 0) return;
    const id = target.polysiumId;
    let stop = false;
    async function tick() {
      try {
        const response = await fetch(`/api/hip4?settle=${target.hlOutcome}`);
        const body = (await response.json()) as LiveBody | { ok: false };
        if (!stop) setSettledBody(body?.ok === true ? body : { ok: false });
      } catch {
        if (!stop) setSettledBody({ ok: false });
      }
      try {
        if (exchangeAddress) await readChain(id);
      } catch {
        if (!stop) setChain(null);
      }
    }
    void tick();
    const timer = window.setInterval(() => void tick(), 8_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [target?.hlOutcome, target?.polysiumId, exchangeAddress]);

  const settled = settledBody && settledBody.ok && target ? settledBody.settlements[String(target.hlOutcome)] : undefined;
  const hasSettled = settled !== undefined;
  const hlDescription = hasSettled ? settledDescription(settled) : null;
  const snapshot = target?.descriptionSnapshot || (chain ? descriptionFromRules(chain.rules) : null);
  const guards =
    target && chain && hasSettled && snapshot
      ? resolveGuards({
          blockTime: chain.blockTime,
          endTime: chain.endTime,
          settled,
          description: hlDescription,
          snapshot,
        })
      : null;
  const fraction = hasSettled ? settledFraction(settled) : null;
  const action = fraction && chain ? mapSettlement(fraction, chain.scalar) : null;
  const resolveData = action && target?.polysiumId != null ? actionCalldata(BigInt(target.polysiumId), action) : null;
  const closeData =
    target?.polysiumId != null
      ? encodeFunctionData({ abi: exchangeAbi, functionName: "closeMarket", args: [BigInt(target.polysiumId)] })
      : null;
  const canClose =
    Boolean(canSign && exchangeAddress && target && chain && hasSettled && snapshot && closeData) &&
    closeMarketAllowed({
      kind: target?.kind ?? "",
      blockTime: chain?.blockTime ?? 0,
      endTime: chain?.endTime ?? 0,
      settled,
      description: hlDescription,
      snapshot: snapshot ?? "",
    });

  async function sendData(label: string, to: Address, data: `0x${string}`) {
    return send(label, to, data);
  }

  async function approveAndNote() {
    if (!calls || !exchangeAddress) return;
    await sendData("Approve HIP-4 seed", LAUNCH_USDC, calls.approve);
  }

  async function createMirror() {
    if (!calls || !exchangeAddress || !selected || !resolver) return;
    const known = registry.get(selected.hlOutcome);
    if (known && known.descriptionSnapshot !== selected.description) return;
    const before = await reader.readContract({
      address: exchangeAddress,
      abi: exchangeAbi,
      functionName: "marketCount",
    });
    const receipt = await sendData(`Create HIP-4 #${selected.hlOutcome}`, exchangeAddress, calls.create);
    if (!receipt) return;
    setCreated((current) => ({ ...current, [selected.hlOutcome]: { id: Number(before), description: selected.description, kind: selected.kind } }));
    setResolveId(selected.hlOutcome);
  }

  async function resolveMirror() {
    if (!resolveData || !exchangeAddress || !target || !action || !guards?.ok) return;
    const label =
      action.kind === "settle" ? `Settle HIP-4 #${target.hlOutcome}` : action.kind === "settleScalar" ? `Settle scalar #${target.hlOutcome}` : `Void HIP-4 #${target.hlOutcome}`;
    await sendData(label, exchangeAddress, resolveData);
    if (target.polysiumId != null) await readChain(target.polysiumId);
  }

  async function closeEarly() {
    if (!canClose || !closeData || !exchangeAddress || !target?.polysiumId) return;
    await sendData(`Close HIP-4 #${target.hlOutcome}`, exchangeAddress, closeData);
    await readChain(target.polysiumId);
  }

  const snapshotDrift = Boolean(selected && registry.get(selected.hlOutcome) && registry.get(selected.hlOutcome)?.descriptionSnapshot !== selected.description);

  return (
    <section className="mt-8 space-y-4">
      <article className="rounded-2xl border border-line bg-surface/40 p-4">
        <h2 className="text-base font-semibold text-fg">Mirror HIP-4 market</h2>
        <p className="mt-2 text-sm text-muted">
          HYPE recurring price binaries, binary prices, and price touches. The $40 seed is {HIP4_SEED.toString()} USDC units and the cap is $400. You sign the approve and the create. This page does not hold a key.
        </p>
        {live === null ? <p className="mt-3 text-sm text-muted">Reading Hyperliquid…</p> : null}
        {live && !live.ok ? (
          <button type="button" className="mt-3 h-11 rounded-lg border border-line px-4 text-sm font-semibold" onClick={() => void loadList()}>
            Hyperliquid did not respond. Retry
          </button>
        ) : null}
        {live?.ok ? (
          <label className="mt-3 block text-sm">
            <span className="font-semibold text-fg">Hyperliquid outcome</span>
            <select
              className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm"
              value={selected ? String(selected.hlOutcome) : ""}
              onChange={(event) => setPicked(Number(event.target.value))}
            >
              {outcomes.map((row) => (
                <option key={row.hlOutcome} value={row.hlOutcome}>
                  #{row.hlOutcome} {row.kind} · {row.question}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {selected && calls ? (
          <div className="mt-3 space-y-2 text-sm">
            <p className="text-fg">{selected.question}</p>
            <p className="break-all text-muted">{selected.marketRules}</p>
            <p className="text-muted">
              Ends {new Date(selected.endTime * 1000).toISOString()} · opening price {selected.openingPriceWad}
              {live?.ok && live.quotes[String(selected.hlOutcome)] ? ` · HL ${live.quotes[String(selected.hlOutcome)]?.cents}¢` : ""}
            </p>
            {snapshotDrift ? <p className="text-down">The live description does not match the committed snapshot. Run hip4-sync before creating this one.</p> : null}
            <p className="text-xs text-faint">USDC approve for the $40 seed</p>
            <pre className="overflow-x-auto rounded-xl border border-line bg-surface p-3 text-xs">{calls.approve}</pre>
            <p className="text-xs text-faint">createMarket</p>
            <pre className="overflow-x-auto rounded-xl border border-line bg-surface p-3 text-xs">{calls.create}</pre>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!canSign || Boolean(busy)} className="h-11 rounded-lg bg-[#8B9CFF] px-4 text-sm font-semibold text-[#0C0E13] disabled:opacity-40" onClick={() => void approveAndNote()}>
                Approve $40 USDC
              </button>
              <button type="button" disabled={!canSign || Boolean(busy) || snapshotDrift || created[selected.hlOutcome] != null || selected.endTime * 1000 <= Date.now()} className="h-11 rounded-lg bg-[#8B9CFF] px-4 text-sm font-semibold text-[#0C0E13] disabled:opacity-40" onClick={() => void createMirror()}>
                {created[selected.hlOutcome] != null ? `Created as #${created[selected.hlOutcome].id}` : "Create market"}
              </button>
            </div>
          </div>
        ) : null}
      </article>

      <article className="rounded-2xl border border-line bg-surface/40 p-4">
        <h2 className="text-base font-semibold text-fg">Resolve HIP-4 mirror</h2>
        <p className="mt-2 text-sm text-muted">
          Fraction 1 settles Yes. Fraction 0 settles No. Any other fraction voids the market, or calls settleScalar when the market is scalar. Trading has to be closed first.
        </p>
        {uniqueResolvable.length === 0 ? <p className="mt-3 text-sm text-muted">No mirrored market has a Polysium id yet.</p> : null}
        {uniqueResolvable.length > 0 ? (
          <label className="mt-3 block text-sm">
            <span className="font-semibold text-fg">Mirrored market</span>
            <select
              className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm"
              value={target ? String(target.hlOutcome) : ""}
              onChange={(event) => {
                setResolveId(Number(event.target.value));
                setSettledBody(null);
                setChain(null);
              }}
            >
              {uniqueResolvable.map((row) => (
                <option key={row.hlOutcome} value={row.hlOutcome}>
                  HL #{row.hlOutcome} · Polysium {row.polysiumId} · {row.kind}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {settledBody?.ok && target && hasSettled ? (
          <div className="mt-3 space-y-2 text-sm">
            <p className="text-xs text-faint">Raw settledOutcome</p>
            <pre className="max-h-80 overflow-auto rounded-xl border border-line bg-surface p-3 text-xs">{JSON.stringify(settled, null, 2)}</pre>
            <ul className="space-y-1">
              <li className={chain && chain.blockTime >= chain.endTime ? "text-up" : "text-down"}>
                Block time {chain ? chain.blockTime : "…"} {chain && chain.blockTime >= chain.endTime ? "is at or after" : "is before"} end {chain?.endTime ?? "…"}
              </li>
              <li className={settled != null ? "text-up" : "text-down"}>{settled != null ? "Hyperliquid result is present." : "Hyperliquid result is null."}</li>
              <li className={hlDescription === snapshot ? "text-up" : "text-down"}>
                {hlDescription === snapshot ? "Description matches the snapshot." : "Description does not match the snapshot."}
              </li>
            </ul>
            {action && resolveData ? (
              <>
                <p className="text-fg">
                  {action.kind === "settle" ? `settle(${target.polysiumId}, ${action.winner})` : action.kind === "settleScalar" ? `settleScalar(${target.polysiumId}, ${action.fraction})` : `voidMarket(${target.polysiumId})`}
                </p>
                <pre className="overflow-x-auto rounded-xl border border-line bg-surface p-3 text-xs">{resolveData}</pre>
              </>
            ) : null}
            {showCloseMarket(target.kind, settled) && closeData ? (
              <div>
                <p className="text-xs text-faint">closeMarket now</p>
                <pre className="mt-1 overflow-x-auto rounded-xl border border-line bg-surface p-3 text-xs">{closeData}</pre>
                <button type="button" disabled={!canClose || Boolean(busy)} className="mt-2 h-11 rounded-lg bg-[#8B9CFF] px-4 text-sm font-semibold text-[#0C0E13] disabled:opacity-40" onClick={() => void closeEarly()}>
                  Close market now
                </button>
              </div>
            ) : null}
            <button type="button" disabled={!canSign || Boolean(busy) || !guards?.ok || !resolveData} className="h-11 rounded-lg bg-[#8B9CFF] px-4 text-sm font-semibold text-[#0C0E13] disabled:opacity-40" onClick={() => void resolveMirror()}>
              Sign resolution
            </button>
          </div>
        ) : null}
      </article>
    </section>
  );
}
