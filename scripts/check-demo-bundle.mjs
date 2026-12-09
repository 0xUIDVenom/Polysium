#!/usr/bin/env node
/**
 * Fail if a non-demo production build still contains the demo catalog or seed.
 * Run after `VITE_DEMO=false VITE_CHAIN=mainnet npm run build`.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

const roots = [".output", "dist", ".vercel/output"];
const forbidden = ["polysium-demo-seed-marker-v1", "thetaqueen", "demo-you", "HIP-4: Will BTC be at or above $47,534"];

async function files(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const path = join(dir, name);
    const info = await stat(path);
    if (info.isDirectory()) await files(path, out);
    else if (/\.(js|mjs|css|html|json)$/.test(name) && info.size < 20_000_000) out.push(path);
  }
  return out;
}

const found = [];
let scanned = 0;
for (const root of roots) {
  for (const path of await files(root)) {
    scanned += 1;
    const text = await readFile(path, "utf8");
    for (const needle of forbidden) {
      if (text.includes(needle)) found.push(`${path}: ${needle}`);
    }
  }
}

if (scanned === 0) {
  console.error("No build output under .output, dist, or .vercel/output. Build with VITE_DEMO=false first.");
  process.exit(1);
}
if (found.length) {
  console.error("Demo data leaked into a non-demo build:");
  for (const line of found) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`Demo bundle check passed (${scanned} files).`);
