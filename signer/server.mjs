// Reference signer and keeper. Polls Hyperliquid's info API for HIP-4 outcome
// books, signs the mid, and can call the fee sink. Keys come from the environment.
//
//   node signer/server.mjs
//   node signer/server.mjs keeper
//
// HIP-4 coin for the YES side of outcome N is `#${N * 10}` (side 0). The NO
// side is `#${N * 10 + 1}`. Books are `{"type":"l2Book","coin":"#..."}` on
// POST https://api.hyperliquid.xyz/info. Outcome ids come from
// `{"type":"outcomeMeta"}`.

import { createServer } from "node:http";
import { createPublicClient, createWalletClient, http, encodeFunctionData, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const infoUrl = process.env.HL_INFO_URL || "https://api.hyperliquid.xyz/info";
const chainId = Number(process.env.CHAIN_ID || 99901);
const rpc = process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const feed = process.env.FEED_ADDRESS;
const sink = process.env.SINK_ADDRESS || "0x66aAbb2bd5BDaD06Cd9956583D191e9a541546b5";
const keys = (process.env.SIGNER_PKS || "").split(",").map((s) => s.trim()).filter(Boolean);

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

async function signQuote(marketId, priceBps, taker, vault, outcomeIndex) {
  if (!feed || !vault || !taker || keys.length === 0) {
    throw new Error("FEED_ADDRESS, VAULT_ADDRESS, taker and SIGNER_PKS are required");
  }
  const client = createPublicClient({ transport: http(rpc) });
  const abi = parseAbi([
    "function epoch() view returns (uint64)",
    "function quoteNonce() view returns (uint256)",
  ]);
  const epoch = await client.readContract({ address: feed, abi, functionName: "epoch" });
  const nonce = await client.readContract({ address: feed, abi, functionName: "quoteNonce" });
  const expiry = BigInt(Math.floor(Date.now() / 1000) + 30);
  const domain = { name: "PolysiumPriceFeed", version: "1", chainId, verifyingContract: feed };
  const types = {
    Quote: [
      { name: "chainId", type: "uint256" },
      { name: "vault", type: "address" },
      { name: "marketId", type: "uint256" },
      { name: "outcomeIndex", type: "uint8" },
      { name: "priceBps", type: "uint16" },
      { name: "expiry", type: "uint64" },
      { name: "taker", type: "address" },
      { name: "nonce", type: "uint256" },
      { name: "epoch", type: "uint64" },
    ],
  };
  const message = {
    chainId: BigInt(chainId),
    vault,
    marketId: BigInt(marketId),
    outcomeIndex,
    priceBps,
    expiry,
    taker,
    nonce,
    epoch,
  };
  const signatures = [];
  for (const key of keys) {
    const account = privateKeyToAccount(key);
    const signature = await account.signTypedData({
      domain,
      types,
      primaryType: "Quote",
      message,
    });
    signatures.push({ address: account.address, signature });
  }
  signatures.sort((a, b) => (a.address.toLowerCase() < b.address.toLowerCase() ? -1 : 1));
  return {
    marketId: String(marketId),
    priceBps,
    expiry: expiry.toString(),
    nonce: nonce.toString(),
    taker,
    vault,
    outcomeIndex,
    epoch: epoch.toString(),
    signatures: signatures.map((row) => row.signature),
    signers: signatures.map((row) => row.address),
  };
}

async function quoteFor(url) {
  const q = new URL(url, "http://localhost").searchParams;
  const outcome = q.get("outcome");
  const marketId = q.get("marketId") || outcome;
  const taker = q.get("taker");
  const outcomeIndex = Number(q.get("outcomeIndex") || 0);
  if (!outcome || !taker) throw new Error("outcome and taker are required");
  const book = await info({ type: "l2Book", coin: outcomeCoin(outcome, outcomeIndex) });
  const mid = midFromBook(book);
  if (mid == null) throw new Error("book missing or wider than 5 cents");
  const priceBps = Math.max(50, Math.min(9950, Math.round(mid * 10_000)));
  return signQuote(marketId, priceBps, taker, process.env.VAULT_ADDRESS, outcomeIndex);
}

async function keeper() {
  const pk = process.env.KEEPER_PK;
  if (!pk) throw new Error("KEEPER_PK is required");
  const account = privateKeyToAccount(pk);
  const client = createPublicClient({ transport: http(rpc) });
  const poolId = process.env.MONTRA_POOL_ID;
  if (poolId) {
    const claimData = encodeFunctionData({
      abi: parseAbi(["function claimMontra(bytes32 poolId) returns (uint256)"]),
      functionName: "claimMontra",
      args: [poolId],
    });
    if (process.env.KEEPER_SEND !== "1") {
      console.log(JSON.stringify({ sink, call: "claimMontra", poolId, dryRun: true }));
    } else {
      const wallet = createWalletClient({ account, transport: http(rpc) });
      const hash = await wallet.sendTransaction({ account, to: sink, data: claimData, chain: null });
      console.log(JSON.stringify({ sink, call: "claimMontra", poolId, hash }));
    }
  }
  const balance = await client.getBalance({ address: sink });
  const min = 10n ** 17n;
  const data = encodeFunctionData({
    abi: parseAbi(["function swapAndFund(address token, uint256 amount)"]),
    functionName: "swapAndFund",
    args: ["0x0000000000000000000000000000000000000000", balance],
  });
  const plan = { sink, hypeWei: balance.toString(), data };
  if (balance < min) {
    console.log(JSON.stringify({ ...plan, skipped: "below 0.1 HYPE" }));
    return;
  }
  if (process.env.KEEPER_SEND !== "1") {
    console.log(JSON.stringify({ ...plan, dryRun: true }));
    return;
  }
  const wallet = createWalletClient({ account, transport: http(rpc) });
  const hash = await wallet.sendTransaction({ account, to: sink, data, chain: null });
  console.log(JSON.stringify({ ...plan, hash }));
}

if (process.argv[2] === "keeper") {
  keeper().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
} else {
  const port = Number(process.env.PORT || 8787);
  createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.pathname === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (url.pathname === "/outcomes") {
        const meta = await info({ type: "outcomeMeta" });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(meta));
        return;
      }
      if (url.pathname === "/quote") {
        const body = await quoteFor(req.url || "/");
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
        return;
      }
      res.writeHead(404);
      res.end();
    } catch (error) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  }).listen(port, "0.0.0.0");
}
