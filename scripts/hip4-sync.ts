/**
 * Read-only HIP-4 mirror sync. No keys and no transactions.
 *
 *   node --experimental-strip-types scripts/hip4-sync.ts
 *
 * Prints createMarket params for the HYPE allowlist and updates
 * deployments/hip4-mirrors.json. When an on-chain question matches, it records
 * polysiumId and the public/deployments/99901.json slug. A failed HL fetch
 * writes nothing.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, defineChain, http, type Address } from "viem";
import {
  HIP4_CAP,
  HIP4_SEED,
  classifyOutcome,
  createMarketParams,
  deploymentSlug,
  descriptionFromRules,
  hip4Question,
  midKey,
  mirrorRules,
  parseDescription,
  resolutionSource,
  type Hip4Kind,
  type Hip4MirrorRecord,
  type RawOutcome,
} from "../src/lib/hip4.ts";

const INFO = "https://api.hyperliquid.xyz/info";
const EXCHANGE = "0x0888f39239835bc91ec82a70f74dd6dff9a073fe" as Address;
const RPC = process.env.ELYSIUM_RPC_URL?.trim() || "https://rpc.elysium.kinetiq.xyz";
const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
});
const MIRRORS = new URL("../deployments/hip4-mirrors.json", import.meta.url);
const PUBLIC_DEPLOY = new URL("../public/deployments/99901.json", import.meta.url);
const ROOT_DEPLOY = new URL("../deployments/99901.json", import.meta.url);

const summaryAbi = [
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

async function postInfo(body: unknown): Promise<unknown> {
  const response = await fetch(INFO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Hyperliquid ${response.status}`);
  return response.json();
}

function readMirrors(): Hip4MirrorRecord[] {
  try {
    const parsed = JSON.parse(readFileSync(MIRRORS, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is Hip4MirrorRecord => {
      if (!row || typeof row !== "object") return false;
      const item = row as Hip4MirrorRecord;
      return typeof item.hlOutcome === "number" && typeof item.descriptionSnapshot === "string" && typeof item.kind === "string";
    });
  } catch {
    return [];
  }
}

async function chainQuestions(): Promise<Map<string, { id: number; rules: string }> | null> {
  try {
    const client = createPublicClient({ chain: elysium, transport: http(RPC) });
    const count = Number(await client.readContract({ address: EXCHANGE, abi: summaryAbi, functionName: "marketCount" }));
    const found = new Map<string, { id: number; rules: string }>();
    const contracts = Array.from({ length: count }, (_, id) => ({
      address: EXCHANGE,
      abi: summaryAbi,
      functionName: "summary" as const,
      args: [BigInt(id)] as const,
    }));
    if (contracts.length === 0) return found;
    const rows = await client.multicall({ contracts, allowFailure: true });
    rows.forEach((row, id) => {
      if (row.status !== "success") return;
      const summary = row.result as { question?: string; rules?: string };
      if (summary.question) found.set(summary.question, { id, rules: summary.rules ?? "" });
    });
    return found;
  } catch (err) {
    console.error(`Chain read skipped: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

type DeployFile = {
  markets?: { id: string; onchainId: number; question: string }[];
  [key: string]: unknown;
};

function writeDeployment(path: URL, entries: { id: string; onchainId: number; question: string }[]) {
  const file = JSON.parse(readFileSync(path, "utf8")) as DeployFile;
  const markets = Array.isArray(file.markets) ? [...file.markets] : [];
  for (const entry of entries) {
    const index = markets.findIndex((row) => row.id === entry.id);
    if (index === -1) markets.push(entry);
    else markets[index] = entry;
  }
  file.markets = markets;
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`);
}

async function main() {
  const [metaRaw, midsRaw] = await Promise.all([
    postInfo({ type: "outcomeMeta" }),
    postInfo({ type: "allMids" }),
  ]);
  const outcomes = (metaRaw as { outcomes?: RawOutcome[] }).outcomes;
  const mids = midsRaw as Record<string, string>;
  if (!Array.isArray(outcomes) || !mids || typeof mids !== "object") {
    throw new Error("Hyperliquid response was not outcome metadata.");
  }

  const existing = readMirrors();
  const byId = new Map(existing.map((row) => [row.hlOutcome, row]));
  const chain = await chainQuestions();
  const now = new Date().toISOString();
  const params = [];
  const seen = new Set<number>();

  for (const outcome of outcomes) {
    if (!outcome || typeof outcome.description !== "string" || typeof outcome.outcome !== "number") continue;
    const classified = classifyOutcome(outcome);
    if (!classified) continue;
    seen.add(outcome.outcome);
    const previous = byId.get(outcome.outcome);
    const kind = (previous?.polysiumId != null ? previous.kind : classified.kind) as Hip4Kind;
    const previewFields = parseDescription(previous?.polysiumId != null ? previous.descriptionSnapshot : outcome.description) ?? classified.fields;
    const question = hip4Question(kind, previewFields);
    const matched = question && chain ? chain.get(question) : undefined;
    const onchainDescription = matched ? descriptionFromRules(matched.rules) : null;
    const description =
      onchainDescription ??
      (previous?.polysiumId != null ? previous.descriptionSnapshot : outcome.description);
    const record: Hip4MirrorRecord = {
      hlOutcome: outcome.outcome,
      polysiumId: matched?.id ?? previous?.polysiumId ?? null,
      descriptionSnapshot: description,
      venue: outcome.venue ?? previous?.venue ?? null,
      kind,
      mirroredAt: previous?.mirroredAt ?? now,
    };
    byId.set(outcome.outcome, record);
    const yesMid = mids[midKey(outcome.outcome, 0)];
    const built = createMarketParams(
      { ...outcome, description: record.descriptionSnapshot, venue: record.venue },
      yesMid,
    );
    if (!built) {
      console.error(`#${outcome.outcome} has no Yes mid at ${midKey(outcome.outcome, 0)}; omitted from createMarket params.`);
      continue;
    }
    params.push({
      ...built,
      polysiumId: record.polysiumId,
      seed: HIP4_SEED.toString(),
      cap: HIP4_CAP.toString(),
      marketRules: mirrorRules(record.descriptionSnapshot, outcome.outcome),
      resolutionSource: resolutionSource(outcome.outcome),
    });
  }

  const mirrors = [...byId.values()].sort((a, b) => a.hlOutcome - b.hlOutcome);
  writeFileSync(MIRRORS, `${JSON.stringify(mirrors, null, 2)}\n`);

  const linked = mirrors.filter((row) => row.polysiumId != null);
  const entries = linked.flatMap((row) => {
    const fields = parseDescription(row.descriptionSnapshot);
    const question = fields ? hip4Question(row.kind, fields) : null;
    if (!question || row.polysiumId == null) return [];
    return [{ id: deploymentSlug(row.hlOutcome), onchainId: row.polysiumId, question }];
  });
  if (entries.length) {
    writeDeployment(PUBLIC_DEPLOY, entries);
    writeDeployment(ROOT_DEPLOY, entries);
  }

  console.log(JSON.stringify({ createMarket: params, mirrored: mirrors.length, linked: entries.length, stillLive: seen.size }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
