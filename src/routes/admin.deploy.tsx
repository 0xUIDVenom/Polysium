import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { type Abi, type Address, type Hash, createPublicClient, createWalletClient, custom, formatUnits, http, keccak256, toBytes, toHex } from "viem";
import { Shell } from "@/components/shell";
import {
  deployBlock as recordedBlock,
  elysium,
  exchangeAddress as recordedExchange,
  feeReserveAddress as recordedReserve,
  roundsAddress as recordedRounds,
  swapHelperAddress as recordedSwap,
  twapSourceAddress as recordedTwap,
} from "@/lib/chains";
import { AERO_HYPE_USDC, RAMSES_HYPE_USDC } from "@/lib/elysium-dex";
import roundsArtifact from "@/lib/rounds-deploy.json";
import twapArtifact from "@/lib/twap-deploy.json";
import {
  LAUNCH_CHAIN_ID,
  LAUNCH_OWNER,
  LAUNCH_USDC,
  deploymentJson,
  exchangeDeployArtifact,
  gasUnitsTotal,
  kntqMarkets,
  launchCaps,
  launchMarkets,
  LIVE_MARKET_CAP,
  LIVE_SEED,
} from "@/lib/admin-deploy";
import swapDeploy from "@/lib/swap-deploy.json";
import { HELPER_STORE, RESERVE_STORE, SAFE_STORE, SWAP_POOL_ID, SWAP_ROUTER } from "@/lib/swap-route";
import { Hip4Admin } from "@/components/hip4-admin";

export const Route = createFileRoute("/admin/deploy")({
  head: () => ({
    meta: [
      { title: "Deploy · Polysium" },
      { name: "description", content: "Owner tools for live Polysium markets." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DeployPage,
});

const MARKETS = launchMarkets();
const KNTQ = kntqMarkets();
const ABI = exchangeDeployArtifact.abi as Abi;
const reserveArtifact = swapDeploy.feeReserve as { bytecode: `0x${string}`; abi: Abi };
const helperArtifact = swapDeploy.hypeSwap as { bytecode: `0x${string}`; abi: Abi };
const ownerAbi = [
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

function isAddress(value: string): value is Address {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}
const ZERO = "0x0000000000000000000000000000000000000000";
const STORE = "polysium.admin-deploy.v1";

const erc20Abi = [
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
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
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isRabby?: boolean;
  providers?: Eip1193[];
};

type SavedMarket = { id: string; marketId: string; hash: string };

type Saved = {
  exchange: string;
  deployBlock: string;
  markets: SavedMarket[];
};

type CheckRow = { label: string; ok: boolean; detail: string };

const publicClient = createPublicClient({ chain: elysium, transport: http(elysium.rpcUrls.default.http[0]) });

const roundsViewAbi = [
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  {
    type: "function",
    name: "assets",
    stateMutability: "view",
    inputs: [{ name: "id", type: "bytes32" }],
    outputs: [
      { name: "symbol", type: "string" },
      { name: "source", type: "address" },
      { name: "window", type: "uint32" },
      { name: "minMoveBps", type: "uint16" },
      { name: "walletCap", type: "uint256" },
      { name: "globalCap", type: "uint256" },
      { name: "bonus", type: "uint256" },
      { name: "paused", type: "bool" },
      { name: "exists", type: "bool" },
    ],
  },
] as const;

function assetAlreadyAdded(value: unknown) {
  if (Array.isArray(value)) return Boolean(value[8]);
  if (value && typeof value === "object" && "exists" in value) return Boolean((value as { exists?: boolean }).exists);
  return false;
}

function rabbyProvider(): Eip1193 | null {
  if (typeof window === "undefined") return null;
  const root = (window as unknown as { ethereum?: Eip1193 }).ethereum;
  if (!root) return null;
  const list = root.providers?.length ? root.providers : [root];
  return list.find((item) => item.isRabby) ?? null;
}

function same(a: string, b: string) {
  return a.toLowerCase() === b.toLowerCase();
}

function shortError(err: unknown) {
  const text = err instanceof Error ? err.message : String(err);
  if (/user rejected|user denied/i.test(text)) return "Request rejected in Rabby.";
  return text.replace(/\s*Request Arguments:[\s\S]*$/, "").slice(0, 220);
}

function cents(wad: bigint) {
  const hundredths = (wad * 10_000n) / 10n ** 18n;
  const whole = hundredths / 100n;
  const frac = (hundredths % 100n).toString().padStart(2, "0");
  return `${whole}.${frac}¢`;
}

function dollars(units: bigint) {
  return `$${Number(formatUnits(units, 6)).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function DeployPage() {
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState(0);
  const [hasRabby, setHasRabby] = useState(false);
  const [seed, setSeed] = useState("40000000");
  const [marketCap, setMarketCap] = useState("400000000");
  const [walletCap, setWalletCap] = useState("10000000");
  const [globalCap, setGlobalCap] = useState("2000000000");
  const [exchange, setExchange] = useState<string>(recordedExchange);
  const [deployBlock, setDeployBlock] = useState(recordedExchange ? recordedBlock.toString() : "0");
  const [created, setCreated] = useState<SavedMarket[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [gasPrice, setGasPrice] = useState(0n);
  const [hypeBalance, setHypeBalance] = useState(0n);
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [copied, setCopied] = useState(false);
  const [feeReserve, setFeeReserve] = useState<string>(recordedReserve);
  const [swapHelper, setSwapHelper] = useState<string>(recordedSwap);
  const [safeOwner, setSafeOwner] = useState<string>(LAUNCH_OWNER);
  const [eoaAck, setEoaAck] = useState(false);
  const [ownerCode, setOwnerCode] = useState<"idle" | "checking" | "safe" | "eoa" | "unread">("idle");
  const [reserveOwnerRead, setReserveOwnerRead] = useState("");
  const [swapOwnerRead, setSwapOwnerRead] = useState("");
  const [kntqIds, setKntqIds] = useState<Record<string, string>>({});
  const [kntqAllowance, setKntqAllowance] = useState<bigint | null>(null);
  const [roundsAddr, setRoundsAddr] = useState<string>(recordedRounds);
  const [liveCaps, setLiveCaps] = useState("");
  const [queuedCaps, setQueuedCaps] = useState("");
  const [reserveBal, setReserveBal] = useState("");
  const [liveFee, setLiveFee] = useState("");
  const [twapAddr, setTwapAddr] = useState<string>(recordedTwap);
  const [roundsCode, setRoundsCode] = useState<"checking" | "code" | "empty" | "unread">(recordedRounds ? "checking" : "empty");
  const [twapCode, setTwapCode] = useState<"checking" | "code" | "empty" | "unread">(recordedTwap ? "checking" : "empty");
  const [redeployAnyway, setRedeployAnyway] = useState(false);
  const [hypeAdded, setHypeAdded] = useState(false);
  const [roundWallet, setRoundWallet] = useState("");
  const [roundGlobal, setRoundGlobal] = useState("");
  const [roundMin, setRoundMin] = useState("");
  const [roundDeviation, setRoundDeviation] = useState("");
  const [roundMinMove, setRoundMinMove] = useState("");
  const hypeId = keccak256(toBytes("HYPE"));

  const caps = useMemo(() => launchCaps(seed, marketCap, walletCap, globalCap), [seed, marketCap, walletCap, globalCap]);
  const ownerOk = same(account, LAUNCH_OWNER);
  const onMainnet = chainId === LAUNCH_CHAIN_ID;
  const canSend = Boolean(account) && ownerOk && onMainnet && caps.ok && !busy;

  useEffect(() => {
    setHasRabby(Boolean(rabbyProvider()));
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || "null") as Saved | null;
      if (recordedExchange) {
        setExchange(recordedExchange);
        setDeployBlock(recordedBlock.toString());
        if (saved?.exchange && same(saved.exchange, recordedExchange)) setCreated(saved.markets ?? []);
      } else if (saved?.exchange) {
        setExchange(saved.exchange);
        setDeployBlock(saved.deployBlock || "0");
        setCreated(saved.markets ?? []);
      }
      setFeeReserve(recordedReserve || localStorage.getItem(RESERVE_STORE) || "");
      setSwapHelper(recordedSwap || localStorage.getItem(HELPER_STORE) || "");
      setRoundsAddr(recordedRounds || "");
      setTwapAddr(recordedTwap || "");
      setSafeOwner(localStorage.getItem(SAFE_STORE) || LAUNCH_OWNER);
    } catch {
      /* a bad local value just means the form starts empty */
    }
    void publicClient.getGasPrice().then(setGasPrice).catch(() => setGasPrice(0n));
    void publicClient.getBalance({ address: LAUNCH_OWNER }).then(setHypeBalance).catch(() => setHypeBalance(0n));
  }, []);

  useEffect(() => {
    let cancel = false;
    async function readCode(address: `0x${string}` | "", set: (next: "checking" | "code" | "empty" | "unread") => void) {
      if (!address) {
        set("empty");
        return;
      }
      set("checking");
      try {
        const code = await publicClient.getCode({ address });
        if (!cancel) set(code && code !== "0x" ? "code" : "empty");
      } catch {
        if (!cancel) set("unread");
      }
    }
    void readCode(recordedRounds, setRoundsCode);
    void readCode(recordedTwap, setTwapCode);
    if (recordedRounds) {
      void publicClient
        .readContract({ address: recordedRounds, abi: roundsViewAbi, functionName: "assets", args: [hypeId] })
        .then((row) => {
          if (!cancel) setHypeAdded(assetAlreadyAdded(row));
        })
        .catch(() => {
          if (!cancel) setHypeAdded(false);
        });
    }
    return () => {
      cancel = true;
    };
  }, [hypeId]);

  useEffect(() => {
    if (!isAddress(safeOwner)) {
      setOwnerCode("idle");
      return;
    }
    let cancelled = false;
    setOwnerCode("checking");
    void publicClient
      .getCode({ address: safeOwner })
      .then((code) => {
        if (cancelled) return;
        setOwnerCode(code && code !== "0x" ? "safe" : "eoa");
      })
      .catch(() => {
        if (!cancelled) setOwnerCode("unread");
      });
    return () => {
      cancelled = true;
    };
  }, [safeOwner]);

  useEffect(() => {
    if (!exchange || !account) return;
    let cancelled = false;
    void (async () => {
      try {
        const count = (await publicClient.readContract({
          address: exchange as Address,
          abi: ABI,
          functionName: "marketCount",
        })) as bigint;
        const found: Record<string, string> = {};
        for (let i = 0; i < Number(count); i++) {
          const summary = (await publicClient.readContract({
            address: exchange as Address,
            abi: ABI,
            functionName: "summary",
            args: [BigInt(i)],
          })) as { question: string };
          const match = KNTQ.find((market) => market.question === summary.question);
          if (match) found[match.id] = String(i);
        }
        const allowance = (await publicClient.readContract({
          address: LAUNCH_USDC,
          abi: erc20Abi,
          functionName: "allowance",
          args: [account as Address, exchange as Address],
        })) as bigint;
        if (!cancelled) {
          setKntqIds(found);
          setKntqAllowance(allowance);
        }
      } catch {
        if (!cancelled) setKntqAllowance(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [exchange, account, note]);

  function remember(next: Saved) {
    setExchange(next.exchange);
    setDeployBlock(next.deployBlock);
    setCreated(next.markets);
    localStorage.setItem(STORE, JSON.stringify(next));
  }

  async function connect() {
    setError("");
    const provider = rabbyProvider();
    if (!provider) {
      setError("Rabby is not installed in this browser.");
      return;
    }
    const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
    const next = accounts[0] ?? "";
    setAccount(next);
    const hex = (await provider.request({ method: "eth_chainId" })) as string;
    setChainId(Number(hex));
  }

  async function switchChain() {
    setError("");
    const provider = rabbyProvider();
    if (!provider) return;
    const chainHex = toHex(LAUNCH_CHAIN_ID);
    try {
      await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainHex }] });
    } catch (err) {
      const missing = shortError(err).includes("4902") || shortError(err).toLowerCase().includes("unrecognized");
      if (!missing) {
        setError(shortError(err));
        return;
      }
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: chainHex,
            chainName: "Elysium",
            nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
            rpcUrls: ["https://rpc.elysium.kinetiq.xyz"],
            blockExplorerUrls: [elysium.blockExplorers.default.url],
          },
        ],
      });
    }
    const hex = (await provider.request({ method: "eth_chainId" })) as string;
    setChainId(Number(hex));
  }

  function wallet() {
    const provider = rabbyProvider();
    if (!provider || !account) throw new Error("Connect Rabby first.");
    return createWalletClient({ account: account as Address, chain: elysium, transport: custom(provider) });
  }

  async function run(label: string, send: () => Promise<Hash>) {
    setBusy(label);
    setError("");
    setNote("");
    try {
      const hash = await send();
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`${label} reverted.`);
      setNote(`${label} confirmed.`);
      return receipt;
    } catch (err) {
      setError(shortError(err));
      return null;
    } finally {
      setBusy("");
    }
  }

  async function deploy() {
    if (!caps.ok) return;
    const receipt = await run("Deploy exchange", () =>
      wallet().deployContract({
        abi: ABI,
        bytecode: exchangeDeployArtifact.bytecode,
        args: [LAUNCH_USDC, account as Address],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (!receipt?.contractAddress) return;
    remember({ exchange: receipt.contractAddress, deployBlock: receipt.blockNumber.toString(), markets: [] });
  }

  async function setCaps(kind: "global" | "wallet") {
    if (!caps.ok || !exchange) return;
    const receipt = await run(kind === "global" ? "Set global cap" : "Set wallet cap", () =>
      wallet().writeContract({
        address: exchange as Address,
        abi: ABI,
        functionName: kind === "global" ? "setGlobalCap" : "setWalletCap",
        args: [kind === "global" ? caps.global : caps.wallet],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (receipt) setNote(kind === "global" ? `Global cap set to ${dollars(caps.global)}.` : `Wallet cap set to ${dollars(caps.wallet)}.`);
  }

  async function approve() {
    if (!caps.ok || !exchange) return;
    const receipt = await run("Approve USDC", () =>
      wallet().writeContract({
        address: LAUNCH_USDC,
        abi: erc20Abi,
        functionName: "approve",
        args: [exchange as Address, caps.approve],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (receipt) setNote(`Approved ${dollars(caps.approve)} USDC.`);
  }

  async function createOne(index: number) {
    if (!caps.ok || !exchange) return;
    const market = MARKETS[index];
    if (!market) return;
    if (created.some((row) => row.id === market.id)) return;
    const before = await publicClient.readContract({
      address: exchange as Address,
      abi: ABI,
      functionName: "marketCount",
    });
    const receipt = await run(`Create ${market.id}`, () =>
      wallet().writeContract({
        address: exchange as Address,
        abi: ABI,
        functionName: "createMarket",
        args: [
          market.question,
          market.rules,
          market.category,
          market.tag,
          ["Yes", "No"],
          false,
          market.endTime,
          account as Address,
          0,
          0,
          caps.seed,
          caps.market,
          market.source,
          market.priceWad,
        ],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (!receipt) return;
    const next = [...created, { id: market.id, marketId: (before as bigint).toString(), hash: receipt.transactionHash }];
    remember({ exchange, deployBlock, markets: next });
  }

  async function readOwner(contract: Address) {
    const owner = await publicClient.readContract({ address: contract, abi: ownerAbi, functionName: "owner" });
    return String(owner);
  }

  const ownerAllowed = ownerCode === "safe" || (ownerCode === "eoa" && eoaAck);
  const roundsLocked = Boolean(recordedRounds) && roundsCode !== "empty";
  const twapLocked = Boolean(recordedTwap) && twapCode !== "empty";

  async function deployReserve() {
    if (!isAddress(safeOwner) || !ownerAllowed) return;
    const receipt = await run("Deploy fee reserve", () =>
      wallet().deployContract({
        abi: reserveArtifact.abi,
        bytecode: reserveArtifact.bytecode,
        args: [LAUNCH_USDC, safeOwner],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (!receipt?.contractAddress) return;
    setFeeReserve(receipt.contractAddress);
    localStorage.setItem(RESERVE_STORE, receipt.contractAddress);
    const owner = await readOwner(receipt.contractAddress).catch(() => "");
    setReserveOwnerRead(owner);
    setNote(owner ? `Fee reserve owner() is ${owner}.` : `Fee reserve ${receipt.contractAddress}.`);
  }

  async function deployHelper() {
    if (!feeReserve || !isAddress(safeOwner) || !ownerAllowed) return;
    const receipt = await run("Deploy HypeSwap", () =>
      wallet().deployContract({
        abi: helperArtifact.abi,
        bytecode: helperArtifact.bytecode,
        args: [LAUNCH_USDC, SWAP_ROUTER, feeReserve as Address, safeOwner],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (!receipt?.contractAddress) return;
    setSwapHelper(receipt.contractAddress);
    localStorage.setItem(HELPER_STORE, receipt.contractAddress);
    const owner = await readOwner(receipt.contractAddress).catch(() => "");
    setSwapOwnerRead(owner);
    setNote(owner ? `HypeSwap owner() is ${owner}.` : `HypeSwap ${receipt.contractAddress}.`);
  }

  const kntqNeed = LIVE_SEED * BigInt(KNTQ.filter((market) => !kntqIds[market.id]).length);

  async function approveKntq() {
    if (!exchange || kntqNeed === 0n) return;
    const receipt = await run("Approve KNTQ seed", () =>
      wallet().writeContract({
        address: LAUNCH_USDC,
        abi: erc20Abi,
        functionName: "approve",
        args: [exchange as Address, kntqNeed],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (receipt) setNote(`Approved ${dollars(kntqNeed)} USDC for the KNTQ seeds.`);
  }

  async function createKntq(index: number) {
    if (!exchange) return;
    const market = KNTQ[index];
    if (!market || kntqIds[market.id]) return;
    if (index > 0 && !kntqIds[KNTQ[0]?.id ?? ""]) return;
    const before = (await publicClient.readContract({
      address: exchange as Address,
      abi: ABI,
      functionName: "marketCount",
    })) as bigint;
    const receipt = await run(`Create ${market.id}`, () =>
      wallet().writeContract({
        address: exchange as Address,
        abi: ABI,
        functionName: "createMarket",
        args: [
          market.question,
          market.rules,
          market.category,
          market.tag,
          ["Yes", "No"],
          false,
          market.endTime,
          account as Address,
          0,
          0,
          LIVE_SEED,
          LIVE_MARKET_CAP,
          market.source,
          market.priceWad,
        ],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (!receipt) return;
    setKntqIds((current) => ({ ...current, [market.id]: before.toString() }));
    setNote(`Created ${market.question} as market ${before.toString()}.`);
  }

  async function refreshChecks() {
    if (!exchange) return;
    setError("");
    try {
      const address = exchange as Address;
      const [owner, pending, fees, quoteBalance, count] = await Promise.all([
        publicClient.readContract({ address, abi: ABI, functionName: "owner" }),
        publicClient.readContract({ address, abi: ABI, functionName: "pendingOwner" }),
        publicClient.readContract({ address, abi: ABI, functionName: "feeRecipient" }),
        publicClient.readContract({ address: LAUNCH_USDC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
        publicClient.readContract({ address, abi: ABI, functionName: "marketCount" }),
      ]);
      const rows: CheckRow[] = [
        { label: "owner()", ok: same(String(owner), account || LAUNCH_OWNER), detail: String(owner) },
        { label: "pendingOwner() == 0", ok: same(String(pending), ZERO), detail: String(pending) },
        { label: "feeRecipient()", ok: same(String(fees), account || LAUNCH_OWNER), detail: String(fees) },
        {
          label: "Exchange USDC balance",
          ok: created.length === 0 ? (quoteBalance as bigint) === 0n : (quoteBalance as bigint) === (caps.ok ? caps.seed * BigInt(created.length) : 0n),
          detail: `${formatUnits(quoteBalance as bigint, 6)} USDC`,
        },
        { label: "marketCount()", ok: (count as bigint) >= BigInt(created.length), detail: String(count) },
      ];
      for (const market of created) {
        const summary = (await publicClient.readContract({
          address,
          abi: ABI,
          functionName: "summary",
          args: [BigInt(market.marketId)],
        })) as { resolver: string };
        const yes = (await publicClient.readContract({
          address,
          abi: ABI,
          functionName: "priceWad",
          args: [BigInt(market.marketId), 0],
        })) as bigint;
        const no = (await publicClient.readContract({
          address,
          abi: ABI,
          functionName: "priceWad",
          args: [BigInt(market.marketId), 1],
        })) as bigint;
        rows.push({
          label: `${market.id} resolver`,
          ok: same(summary.resolver, account || LAUNCH_OWNER),
          detail: summary.resolver,
        });
        rows.push({
          label: `${market.id} prices`,
          ok: yes > 0n && no > 0n && yes + no > 990000000000000000n && yes + no < 1010000000000000000n,
          detail: `Yes ${cents(yes)} · No ${cents(no)}`,
        });
      }
      setChecks(rows);
    } catch (err) {
      setError(shortError(err));
    }
  }

  const deviationOk = /^[0-9]+$/.test(roundDeviation) && Number(roundDeviation) >= 1 && Number(roundDeviation) <= 200;
  const moveOk = /^[0-9]+$/.test(roundMinMove) && Number(roundMinMove) >= 1 && Number(roundMinMove) <= 100;
  const roundCaps =
    /^[0-9]+$/.test(roundWallet) &&
    /^[0-9]+$/.test(roundGlobal) &&
    /^[0-9]+$/.test(roundMin) &&
    deviationOk &&
    moveOk &&
    BigInt(roundWallet || "0") > 0n &&
    BigInt(roundWallet || "0") <= 2_000_000n &&
    BigInt(roundGlobal || "0") >= BigInt(roundWallet || "0") &&
    BigInt(roundGlobal || "0") <= 8_000_000n &&
    BigInt(roundMin || "0") > 0n;

  async function deployRounds() {
    if (!feeReserve || !ownerAllowed) return;
    if (recordedRounds && roundsCode !== "empty" && !redeployAnyway) return;
    const receipt = await run("Deploy rounds", () =>
      wallet().deployContract({
        abi: roundsArtifact.abi as Abi,
        bytecode: roundsArtifact.bytecode as `0x${string}`,
        args: [LAUNCH_USDC, feeReserve],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (receipt?.contractAddress) setRoundsAddr(receipt.contractAddress);
  }

  async function deployTwap() {
    if (!ownerAllowed) return;
    if (recordedTwap && twapCode !== "empty" && !redeployAnyway) return;
    const receipt = await run("Deploy TWAP source", () =>
      wallet().deployContract({
        abi: twapArtifact.abi as Abi,
        bytecode: twapArtifact.bytecode as `0x${string}`,
        args: [],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (receipt?.contractAddress) setTwapAddr(receipt.contractAddress);
  }

  async function readRoundStatus() {
    if (!roundsAddr) return;
    setError("");
    try {
      const asset = (await publicClient.readContract({
        address: roundsAddr as Address,
        abi: roundsArtifact.abi as Abi,
        functionName: "assets",
        args: [hypeId],
      })) as readonly unknown[];
      const walletUnits = asset[4] as bigint;
      const roundUnits = asset[5] as bigint;
      setLiveCaps(`Wallet ${dollars(walletUnits)} · round ${dollars(roundUnits)}. Hard ceiling $5 and $12.`);
      const pending = (await publicClient.readContract({
        address: roundsAddr as Address,
        abi: roundsArtifact.abi as Abi,
        functionName: "pendingCaps",
        args: [hypeId],
      })) as readonly [bigint, bigint, bigint, boolean];
      setQueuedCaps(
        pending[3]
          ? `Queued wallet ${dollars(pending[1])} and round ${dollars(pending[2])}. Executes after ${new Date(Number(pending[0]) * 1000).toISOString()}.`
          : "No cap increase is queued.",
      );
      const fee = (await publicClient.readContract({
        address: roundsAddr as Address,
        abi: roundsArtifact.abi as Abi,
        functionName: "feeBps",
      })) as bigint;
      setLiveFee(`${fee.toString()} bps`);
      if (feeReserve) {
        const bal = (await publicClient.readContract({
          address: LAUNCH_USDC,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [feeReserve as Address],
        })) as bigint;
        setReserveBal(dollars(bal));
      }
    } catch (err) {
      setError(shortError(err));
    }
  }

  async function addHypeAsset() {
    if (!recordedRounds || !recordedTwap || !roundCaps || !ownerAllowed || !account) return;
    const roundsTarget: Address = recordedRounds;
    const twapTarget: Address = recordedTwap;
    setError("");
    try {
      const owner = (await publicClient.readContract({
        address: roundsTarget,
        abi: roundsViewAbi,
        functionName: "owner",
      })) as Address;
      if (!same(owner, account)) {
        setError(`Rounds owner is ${owner}. This wallet cannot add HYPE.`);
        return;
      }
      const existing = await publicClient.readContract({
        address: roundsTarget,
        abi: roundsViewAbi,
        functionName: "assets",
        args: [hypeId],
      });
      if (assetAlreadyAdded(existing)) {
        setHypeAdded(true);
        setError("HYPE is already added on the recorded Rounds contract.");
        return;
      }
    } catch (err) {
      setError(shortError(err));
      return;
    }
    const fed = await run("Set HYPE pools", () =>
      wallet().writeContract({
        address: twapTarget,
        abi: twapArtifact.abi as Abi,
        functionName: "setFeed",
        args: [hypeId, RAMSES_HYPE_USDC, AERO_HYPE_USDC, true, 18, 6, Number(roundDeviation), Number(roundMinMove), BigInt(roundMin)],
        chain: elysium,
        account: account as Address,
      }),
    );
    if (!fed) return;
    await run("Add HYPE", () =>
      wallet().writeContract({
        address: roundsTarget,
        abi: roundsArtifact.abi as Abi,
        functionName: "addAsset",
        args: [hypeId, "HYPE", twapTarget, 300, Number(roundMinMove), BigInt(roundWallet), BigInt(roundGlobal)],
        chain: elysium,
        account: account as Address,
      }),
    );
  }

  const json = exchange
    ? JSON.stringify(
        deploymentJson({
          exchange,
          feeRecipient: account || LAUNCH_OWNER,
          resolver: account || LAUNCH_OWNER,
          owner: account || LAUNCH_OWNER,
          deployBlock,
        }),
        null,
        2,
      )
    : "";

  const gasCost = gasPrice > 0n ? gasUnitsTotal() * gasPrice : 0n;
  const hype = gasCost > 0n ? formatUnits(gasCost, 18) : "";
  const held = hypeBalance > 0n ? formatUnits(hypeBalance, 18) : "";
  const gasFits = gasCost > 0n && hypeBalance > gasCost * 5n;

  return (
    <Shell>
      <article className="mx-auto max-w-2xl">
        {recordedExchange || recordedReserve || recordedSwap ? (
          <p className="rounded-xl border border-[#8B9CFF]/40 bg-[#8B9CFF]/10 px-4 py-3 text-sm font-semibold text-fg">
            Already deployed: {recordedExchange ? `exchange ${recordedExchange.slice(0, 6)}…` : ""}
            {recordedReserve ? ` · FeeReserve ${recordedReserve.slice(0, 6)}…` : ""}
            {recordedSwap ? ` · HypeSwap ${recordedSwap.slice(0, 6)}…` : ""}
            {recordedRounds ? ` · Rounds ${recordedRounds.slice(0, 6)}…` : ""}
            {recordedTwap ? ` · TWAP ${recordedTwap.slice(0, 6)}…` : ""}
          </p>
        ) : null}
        <p className="mt-4 text-xs font-semibold tracking-wide text-[#c5ceff] uppercase">Owner only</p>
        <h1 className="mt-2 text-3xl font-semibold text-fg">Markets are live</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Sign each step in Rabby with {LAUNCH_OWNER}. This page is not in the nav. The contract owner, the resolver, and the fee recipient are the connected address. The seed floor is $40 so both markets fit in the USDC balance.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Wallet cap is the most one wallet can spend buying into one market. It does not limit the seed. Market cap is the most collateral one market can hold. Global cap is the ceiling across every market. A wallet cap of $10 still allows the $40 seed.
        </p>
        {hype ? (
          <p className="mt-3 text-sm text-fg">
            At the current gas price these six transactions use about {Number(hype).toFixed(6)} HYPE.
            {held ? ` This wallet holds ${Number(held).toFixed(4)} HYPE.` : ""}
            {gasFits ? " That covers the deploy with room to spare." : held ? " That is tight against the HYPE balance. Stop and check the gas price." : ""}
          </p>
        ) : null}

        <section className="mt-8 grid gap-3 sm:grid-cols-2">
          <Field label="SEED" hint="40000000 = $40" value={seed} onChange={setSeed} />
          <Field label="MARKET_CAP" hint="400000000 = $400" value={marketCap} onChange={setMarketCap} />
          <Field label="WALLET_CAP" hint="10000000 = $10" value={walletCap} onChange={setWalletCap} />
          <Field label="GLOBAL_CAP" hint="2000000000 = $2,000" value={globalCap} onChange={setGlobalCap} />
        </section>
        {!caps.ok ? <p className="mt-3 text-sm text-down">{caps.message}</p> : null}

        <ol className="mt-8 space-y-4">
          <Step n="1" title="Connect Rabby and switch to Elysium">
            <p className="text-sm text-muted">
              {hasRabby ? "Rabby is installed." : "Install Rabby, then reload this page."}{" "}
              {account ? `Connected ${account}.` : "Not connected."} {chainId ? `Chain ${chainId}.` : ""}
            </p>
            {!ownerOk && account ? <p className="mt-2 text-sm text-down">Switch Rabby to {LAUNCH_OWNER}.</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Action disabled={Boolean(busy)} onClick={() => void connect()}>
                Connect Rabby
              </Action>
              <Action disabled={!account || Boolean(busy)} onClick={() => void switchChain()}>
                Switch or add chain 99901
              </Action>
            </div>
          </Step>

          <Step n="2" title="Deploy the exchange, then set the caps">
            <p className="text-sm text-muted">
              The constructor sets the fee recipient to the connected wallet and the owner to that same wallet. pendingOwner stays zero. Then set the two caps. Creating a market reverts while the global cap is zero.
            </p>
            {exchange ? <p className="mt-2 text-sm text-fg break-all">Exchange {exchange}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Action disabled={!canSend || Boolean(exchange)} onClick={() => void deploy()}>
                Deploy exchange
              </Action>
              <Action disabled={!canSend || !exchange} onClick={() => void setCaps("global")}>
                Set global cap
              </Action>
              <Action disabled={!canSend || !exchange} onClick={() => void setCaps("wallet")}>
                Set wallet cap
              </Action>
            </div>
          </Step>

          <Step n="3" title="Approve USDC">
            <p className="text-sm text-muted">
              Approves {caps.ok ? dollars(caps.approve) : "the two seeds"} of {LAUNCH_USDC} to the exchange. At the default seed that is exactly 80 USDC.
            </p>
            <div className="mt-3">
              <Action disabled={!canSend || !exchange} onClick={() => void approve()}>
                Approve {caps.ok ? dollars(caps.approve) : "USDC"}
              </Action>
            </div>
          </Step>

          <Step n="4" title="Create the two HYPE markets">
            <ul className="space-y-2 text-sm text-muted">
              {MARKETS.map((market) => (
                <li key={market.id}>
                  {market.id}: {market.question}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              {MARKETS.map((market, index) => (
                <Action
                  key={market.id}
                  disabled={!canSend || !exchange || created.some((row) => row.id === market.id) || (index > 0 && !created.some((row) => row.id === MARKETS[0]?.id))}
                  onClick={() => void createOne(index)}
                >
                  {created.some((row) => row.id === market.id) ? `${market.id} created` : `Create ${market.id}`}
                </Action>
              ))}
            </div>
          </Step>

          <Step n="5" title="Post-deploy checks">
            <Action disabled={!exchange || Boolean(busy)} onClick={() => void refreshChecks()}>
              Read checks
            </Action>
            <ul className="mt-3 space-y-2">
              {checks.map((row) => (
                <li key={row.label} className="text-sm">
                  <span className={row.ok ? "text-up" : "text-down"}>{row.ok ? "Pass" : "Fail"}</span>
                  <span className="ml-2 text-fg">{row.label}</span>
                  <span className="mt-0.5 block break-all text-muted">{row.detail}</span>
                </li>
              ))}
            </ul>
          </Step>

          <Step n="6" title="Deployment JSON">
            <pre className="overflow-x-auto rounded-xl border border-line bg-surface p-3 text-xs text-fg">{json || "Deploy first. The JSON appears here."}</pre>
            <div className="mt-3">
              <Action
                disabled={!json}
                onClick={() => {
                  void navigator.clipboard.writeText(json).then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? "Copied" : "Copy JSON"}
              </Action>
            </div>
          </Step>

          <Step n="7" title="Deploy HypeSwap">
            <p className="text-sm text-muted">
              HypeSwap only swaps. Native HYPE goes through Uniswap v4 router {SWAP_ROUTER}, pool {SWAP_POOL_ID}, the hookless 0.30% HYPE/USDC pool. The contract takes 0.30% (immutable cap 1%) and sends all of it to the fee reserve, then sends the USDC to the trader. The trader buys from their own wallet, so the $10 wallet cap stays on that wallet. You sign both deploys. This page does not hold a key.
            </p>
            <p className="mt-2 text-sm text-muted">
              The field starts as 0x4b29CcFBE2E4C48861AAfbA97A6ce8D77b9328fd. An EOA can own the contracts for now. Transfer ownership to a Safe later. The new owner has to accept. Fee, reserve, and FeeReserve payout changes wait 2 days. Renounce is disabled.
            </p>
            <label className="mt-3 block text-sm">
              <span className="font-semibold text-fg">Safe address (recommended; owner is currently an EOA)</span>
              <input
                value={safeOwner}
                spellCheck={false}
                onChange={(event) => {
                  const next = event.target.value.trim();
                  setSafeOwner(next);
                  setEoaAck(false);
                  try {
                    localStorage.setItem(SAFE_STORE, next);
                  } catch {
                    /* the field still holds the address for this visit */
                  }
                }}
                className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-[#8B9CFF]"
              />
            </label>
            {ownerCode === "checking" ? <p className="mt-2 text-sm text-muted">Reading code at that address.</p> : null}
            {ownerCode === "eoa" ? (
              <div className="mt-2">
                <p className="text-sm text-down">This address has no code. It is an EOA, not a Safe.</p>
                <label className="mt-2 flex items-start gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={eoaAck}
                    onChange={(event) => setEoaAck(event.target.checked)}
                  />
                  <span>I understand: temporary EOA owner, will transfer to a Safe later</span>
                </label>
              </div>
            ) : null}
            {ownerCode === "safe" ? <p className="mt-2 text-sm text-up">That address has code.</p> : null}
            {ownerCode === "unread" ? <p className="mt-2 text-sm text-down">Could not read code for that address.</p> : null}
            {account && safeOwner.toLowerCase() === account.toLowerCase() ? (
              <p className="mt-2 text-sm text-down">That is the signing wallet. The owner should be a Safe address.</p>
            ) : null}
            {feeReserve ? <p className="mt-2 break-all text-sm text-fg">Fee reserve {feeReserve}</p> : null}
            {reserveOwnerRead ? <p className="mt-1 break-all text-sm text-fg">Fee reserve owner() {reserveOwnerRead}</p> : null}
            {swapHelper ? <p className="mt-2 break-all text-sm text-fg">HypeSwap {swapHelper}</p> : null}
            {swapOwnerRead ? <p className="mt-1 break-all text-sm text-fg">HypeSwap owner() {swapOwnerRead}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Action
                disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !ownerAllowed || Boolean(recordedReserve)}
                onClick={() => void deployReserve()}
              >
                {recordedReserve ? "Fee reserve deployed" : "Deploy fee reserve"}
              </Action>
              <Action
                disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !feeReserve || !ownerAllowed || Boolean(recordedSwap)}
                onClick={() => void deployHelper()}
              >
                {recordedSwap ? "HypeSwap deployed" : "Deploy HypeSwap"}
              </Action>
            </div>
          </Step>

          <Step n="8" title="Add markets">
            <p className="text-sm text-muted">
              Two KNTQ markets on the exchange that is already live. Each one uses the same $40 seed and $400 market cap as the two HYPE markets. The resolver is {LAUNCH_OWNER}, the wallet you sign with. You resolve them by hand.
            </p>
            <p className="mt-2 text-sm text-fg">
              Seed {dollars(LIVE_SEED)} USDC per market. Both markets need {dollars(LIVE_SEED * 2n)} USDC before the creates.
              {kntqAllowance != null ? ` Current allowance ${dollars(kntqAllowance)}.` : ""}
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              {KNTQ.map((market) => (
                <li key={market.id}>
                  <span className="text-fg">{market.question}</span>
                  <span className="mt-0.5 block">{market.rules}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <Action disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !exchange || kntqNeed === 0n || (kntqAllowance != null && kntqAllowance >= kntqNeed)} onClick={() => void approveKntq()}>
                {kntqNeed === 0n ? "Seeds already created" : `Approve ${dollars(kntqNeed)} USDC`}
              </Action>
              {KNTQ.map((market, index) => (
                <Action
                  key={market.id}
                  disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !exchange || Boolean(kntqIds[market.id]) || (index > 0 && !kntqIds[KNTQ[0]?.id ?? ""]) || kntqAllowance == null || kntqAllowance < LIVE_SEED}
                  onClick={() => void createKntq(index)}
                >
                  {kntqIds[market.id] ? `${market.strike} created` : `Create $${market.strike}`}
                </Action>
              ))}
            </div>
          </Step>
        </ol>

        <section className="mt-8 rounded-2xl border border-line p-4">
          <h2 className="text-lg font-semibold text-fg">5-minute rounds</h2>
          <p className="mt-2 text-sm text-muted">
            HYPE is priced from the Ramses pool {RAMSES_HYPE_USDC.slice(0, 8)}… and the Aerodrome pool {AERO_HYPE_USDC.slice(0, 8)}…. Bets close at the lock. Both 5-minute averages are measured after that. Launch caps are $2 per wallet and $8 per round. A later increase waits 24 hours and stops at $5 per wallet and $12 per round. The safe level depends on DEX liquidity, not on the house pool. Settled rounds pay 3% into the same fee reserve as HypeSwap. Refunds pay nothing. The price source on this page is the TWAP.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Round wallet cap" hint="launch max 2000000 = $2" value={roundWallet} onChange={setRoundWallet} />
            <Field label="Round cap" hint="launch max 8000000 = $8" value={roundGlobal} onChange={setRoundGlobal} />
            <Field label="Min in-range liquidity" hint="harmonic mean over each window" value={roundMin} onChange={setRoundMin} />
            <Field label="Max disagreement, bps" hint="1 to 200. 50 is half a percent" value={roundDeviation} onChange={setRoundDeviation} />
            <Field label="Minimum move, bps" hint="default 10. Smaller moves refund" value={roundMinMove} onChange={setRoundMinMove} />
          </div>
          <label className="mt-3 block text-sm">
            <span className="font-semibold text-fg">Safe address (recommended; owner is currently an EOA)</span>
            <input
              value={safeOwner}
              spellCheck={false}
              onChange={(event) => {
                const next = event.target.value.trim();
                setSafeOwner(next);
                setEoaAck(false);
                try {
                  localStorage.setItem(SAFE_STORE, next);
                } catch {
                  /* the field still holds the address for this visit */
                }
              }}
              className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-[#8B9CFF]"
            />
          </label>
          {ownerCode === "checking" ? <p className="mt-2 text-sm text-muted">Reading code at that address.</p> : null}
          {ownerCode === "eoa" ? (
            <div className="mt-2">
              <p className="text-sm text-down">This address has no code. It is an EOA, not a Safe.</p>
              <label className="mt-2 flex items-start gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={eoaAck}
                  onChange={(event) => setEoaAck(event.target.checked)}
                />
                <span>I understand: temporary EOA owner, will transfer to a Safe later</span>
              </label>
            </div>
          ) : null}
          {ownerCode === "safe" ? <p className="mt-2 text-sm text-up">That address has code.</p> : null}
          {ownerCode === "unread" ? <p className="mt-2 text-sm text-down">Could not read code for that address.</p> : null}
          {account && safeOwner.toLowerCase() === account.toLowerCase() ? (
            <p className="mt-2 text-sm text-down">That is the signing wallet. The owner should be a Safe address.</p>
          ) : null}
          {roundsLocked || twapLocked ? (
            <label className="mt-3 flex items-start gap-2 text-sm text-fg">
              <input type="checkbox" className="mt-1" checked={redeployAnyway} onChange={(event) => setRedeployAnyway(event.target.checked)} />
              <span>Deploy a new one anyway</span>
            </label>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Action disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !feeReserve || !ownerAllowed || (roundsLocked && !redeployAnyway)} onClick={() => void deployRounds()}>
              {roundsLocked && !redeployAnyway ? "Already deployed" : "Deploy rounds"}
            </Action>
            <Action disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !ownerAllowed || (twapLocked && !redeployAnyway)} onClick={() => void deployTwap()}>
              {twapLocked && !redeployAnyway ? "Already deployed" : "Deploy TWAP source"}
            </Action>
            <Action disabled={!account || !ownerOk || !onMainnet || Boolean(busy) || !ownerAllowed || !recordedRounds || !recordedTwap || !roundCaps || hypeAdded} onClick={() => void addHypeAsset()}>
              {hypeAdded ? "HYPE already added" : "Add HYPE rounds"}
            </Action>
          </div>
          <p className="mt-2 text-sm text-muted">Add HYPE rounds uses the recorded Rounds and TWAP source.</p>
          <div className="mt-3">
            <Action disabled={!roundsAddr || Boolean(busy)} onClick={() => void readRoundStatus()}>
              Read caps and fees
            </Action>
          </div>
          {liveCaps ? <p className="mt-2 text-sm text-fg">{liveCaps}</p> : null}
          {queuedCaps ? <p className="mt-1 text-sm text-muted">{queuedCaps}</p> : null}
          {liveFee ? <p className="mt-1 text-sm text-fg">Round fee {liveFee}. Maximum 500 bps.</p> : null}
          {reserveBal ? <p className="mt-1 text-sm text-fg">Fee reserve {reserveBal} USDC</p> : null}
          {feeReserve ? <p className="mt-2 break-all text-sm text-fg">Shared fee reserve {feeReserve}</p> : <p className="mt-2 text-sm text-muted">Deploy the HypeSwap fee reserve first. Rounds pays into that contract.</p>}
          {roundsAddr ? <p className="mt-2 break-all text-sm text-fg">Rounds {roundsAddr}</p> : null}
          {twapAddr ? <p className="mt-1 break-all text-sm text-fg">TWAP source {twapAddr}</p> : null}
        </section>

        <Hip4Admin
          account={account}
          canSign={Boolean(account) && ownerOk && onMainnet && !busy && Boolean(exchange)}
          busy={busy}
          exchange={exchange}
          send={async (label, to, data) => {
            if (!account) return null;
            return run(label, () => wallet().sendTransaction({ to, data, account: account as Address, chain: elysium }));
          }}
        />

        {busy ? <p className="mt-4 text-sm text-fg">Waiting for {busy}…</p> : null}
        {note ? <p className="mt-2 text-sm text-up">{note}</p> : null}
        {error ? <p className="mt-2 text-sm text-down">{error}</p> : null}
      </article>
    </Shell>
  );
}

function Field({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-sm">
      <span className="font-semibold text-fg">{label}</span>
      <input
        value={value}
        inputMode="numeric"
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-[#8B9CFF]"
      />
      <span className="mt-1 block text-xs text-muted">{hint}</span>
    </label>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <li className="rounded-2xl border border-line bg-surface/40 p-4">
      <h2 className="text-base font-semibold text-fg">
        {n}. {title}
      </h2>
      <div className="mt-2">{children}</div>
    </li>
  );
}

function Action({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="h-11 rounded-lg bg-[#8B9CFF] px-4 text-sm font-semibold text-[#0C0E13] disabled:opacity-40"
    >
      {children}
    </button>
  );
}
