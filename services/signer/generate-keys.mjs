#!/usr/bin/env node
// Writes three env files and prints only the public addresses.
import { mkdirSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: node generate-keys.mjs <directory>");
  process.exit(1);
}
mkdirSync(dir, { recursive: true });

for (let i = 1; i <= 3; i += 1) {
  const key = generatePrivateKey();
  const account = privateKeyToAccount(key);
  const path = `${dir}/signer-${i}.env`;
  writeFileSync(path, `SIGNER_KEY=${key}\n`, { mode: 0o600 });
  console.log(`signer ${i}: ${account.address}`);
}
console.log(`Wrote key files under ${dir}. They stay on this machine.`);
