#!/usr/bin/env node
// One signer process, one key. Polls Hyperliquid HIP-4 books and signs
// the PolysiumPriceFeed Quote (the price message the feed checks).
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const infoUrl = process.env.HL_INFO_URL || "https://api.hyperliquid.xyz/info";
const chainId = Number(process.env.CHAIN_ID || 99901);
const rpc = process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const feed = (process.env.FEED_ADDRESS || "").trim();
const intervalMs = Number(process.env.SIGN_INTERVAL_MS || 5000);
const port = Number(process.env.PORT || 8787);

function loadKey() {
  const file = (process.env.SIGNER_KEYFILE || "").trim();
  const inline = (process.env.SIGNER_KEY || "").trim();
  const raw = file ? readFileSync(file, "utf8").trim() : inline;
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error("Set SIGNER_KEYFILE or SIGNER_KEY to one hex private key. Do not commit it.");
  }
  return privateKeyToAccount(raw);
}

const account = loadKey();
const quotes = new Map();
let epoch = BigInt(process.env.EPOCH || 1);
let lastPoll = 0;
let lastError = "";
const nonces = new Map();
let cursor = 0;

function outcomeCoin(outcome, side = 0) {
  return `#${Number(outcome) * 10 + Number(side)}`;
}

async function info(body) {
  const response = await fetch(infoUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`hyperliquid ${response.status}`);
  return response.json();
}

function midFromBook(book) {
  const bid = Number(book?.levels?.[0]?.[0]?.px);
  const ask = Number(book?.levels?.[1]?.[0]?.px);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid) return null;
  if (ask - bid > 0.05) return null;
  return (bid + ask) / 2;
}

async function readEpoch() {
  if (!feed) return;
  const client = createPublicClient({ transport: http(rpc) });
  const value = await client.readContract({
    address: feed,
    abi: [{ type: "function", name: "epoch", stateMutability: "view", inputs: [], outputs: [{ type: "uint64" }] }],
    functionName: "epoch",
  });
  epoch = BigInt(value);
}

async function signOne(outcomeId) {
  const book = await info({ type: "l2Book", coin: outcomeCoin(outcomeId, 0) });
  const mid = midFromBook(book);
  if (mid == null) return;
  const priceBps = Math.max(50, Math.min(9950, Math.round(mid * 10_000)));
  const observedAt = BigInt(Math.floor(Date.now() / 1000));
  const nonce = (nonces.get(outcomeId) ?? BigInt(Date.now())) + 1n;
  nonces.set(outcomeId, nonce);
  const verifyingContract = feed || "0x0000000000000000000000000000000000000000";
  const message = { marketId: BigInt(outcomeId), priceBps, observedAt, nonce, epoch };
  const signature = await account.signTypedData({
    domain: { name: "PolysiumPriceFeed", version: "1", chainId, verifyingContract },
    types: {
      Quote: [
        { name: "marketId", type: "uint256" },
        { name: "priceBps", type: "uint16" },
        { name: "observedAt", type: "uint64" },
        { name: "nonce", type: "uint256" },
        { name: "epoch", type: "uint64" },
      ],
    },
    primaryType: "Quote",
    message,
  });
  quotes.set(String(outcomeId), {
    primaryType: "Quote",
    domain: { name: "PolysiumPriceFeed", version: "1", chainId, verifyingContract },
    message: {
      marketId: message.marketId.toString(),
      priceBps,
      observedAt: observedAt.toString(),
      nonce: nonce.toString(),
      epoch: epoch.toString(),
    },
    signature,
    signer: account.address,
  });
}

async function poll() {
  try {
    await readEpoch();
    const meta = await info({ type: "outcomeMeta" });
    const rows = Array.isArray(meta) ? meta : meta?.outcomes ?? [];
    const ids = rows
      .map((row) => (row && typeof row === "object" ? row.outcome ?? row.id ?? row.outcomeId : row))
      .filter((id) => id != null && !Number.isNaN(Number(id)));
    const start = ids.length ? cursor % ids.length : 0;
    cursor += 20;
    const batch = ids.slice(start, start + 20);
    for (const id of batch) await signOne(id);
    lastPoll = Date.now();
    lastError = "";
  } catch (error) {
    lastError = error instanceof Error ? error.message : "poll failed";
  }
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname === "/health") {
    send(res, 200, {
      ok: true,
      signer: account.address,
      quotes: quotes.size,
      lastPoll,
      feed: feed || null,
      error: lastError || null,
    });
    return;
  }
  if (url.pathname === "/quotes") {
    send(res, 200, [...quotes.values()]);
    return;
  }
  if (url.pathname === "/quote") {
    const outcome = url.searchParams.get("outcome");
    const row = outcome ? quotes.get(outcome) : undefined;
    if (!row) {
      send(res, 404, { error: "no quote yet" });
      return;
    }
    send(res, 200, row);
    return;
  }
  send(res, 404, { error: "not found" });
}).listen(port, "0.0.0.0");

void poll();
setInterval(() => void poll(), intervalMs);
