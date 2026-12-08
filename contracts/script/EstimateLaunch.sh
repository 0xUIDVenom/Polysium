#!/bin/sh
# Estimate HYPE to deploy the fee sink, the price feed, the vault, and to open
# 20 markets on Elysium mainnet. Reads the live gas price. Does not broadcast.
set -eu
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin"
RPC="${RPC:-https://rpc.elysium.kinetiq.xyz}"
GAS_PRICE=$(cast gas-price --rpc-url "$RPC")
CREATE_MARKET=111943
SINK_DEPLOY=1977677

anvil --port 18545 --silent >/tmp/elysium-estimate-anvil.log 2>&1 &
ANVIL=$!
trap 'kill "$ANVIL" 2>/dev/null || true' EXIT
i=0
while ! cast block-number --rpc-url http://127.0.0.1:18545 >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 50 ]; then echo "anvil did not start" >&2; exit 1; fi
  sleep 0.1
done

PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
OWNER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
SIGNER=$OWNER
FEED_ARGS=$(cast abi-encode "constructor(address,address[],uint8)" "$OWNER" "[$SIGNER]" 1)
FEED_BYTE=$(forge inspect PolysiumPriceFeed bytecode)
FEED_INIT=${FEED_BYTE}${FEED_ARGS#0x}
cast send --private-key "$PK" --rpc-url http://127.0.0.1:18545 --json --create "$FEED_INIT" > /tmp/feed-deploy.json
FEED_GAS=$(python3 -c "import json; print(int(json.load(open('/tmp/feed-deploy.json'))['gasUsed'],16))")
FEED=$(python3 -c "import json; print(json.load(open('/tmp/feed-deploy.json'))['contractAddress'])")

USDC=0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65
VAULT_ARGS=$(cast abi-encode "constructor(address,address,address)" "$USDC" "$FEED" "$OWNER")
VAULT_BYTE=$(forge inspect PolysiumVault bytecode)
VAULT_INIT=${VAULT_BYTE}${VAULT_ARGS#0x}
cast send --private-key "$PK" --rpc-url http://127.0.0.1:18545 --json --create "$VAULT_INIT" > /tmp/vault-deploy.json
VAULT_GAS=$(python3 -c "import json; print(int(json.load(open('/tmp/vault-deploy.json'))['gasUsed'],16))")

MARKETS=$((CREATE_MARKET * 20))
TOTAL=$((SINK_DEPLOY + FEED_GAS + VAULT_GAS + MARKETS))
python3 - "$GAS_PRICE" "$SINK_DEPLOY" "$FEED_GAS" "$VAULT_GAS" "$CREATE_MARKET" "$MARKETS" "$TOTAL" << 'PY'
import sys
price, sink, feed, vault, one, markets, total = map(int, sys.argv[1:])
def hype(gas):
    return gas * price / 1e18
print(f"gas price wei: {price}")
print(f"gas price gwei: {price/1e9:.4f}")
print(f"VaultFeeSink deploy gas: {sink}")
print(f"PolysiumPriceFeed deploy gas: {feed}")
print(f"PolysiumVault deploy gas: {vault}")
print(f"createMarket gas: {one}")
print(f"20 markets gas: {markets}")
print(f"total gas: {total}")
print(f"HYPE for sink: {hype(sink):.6f}")
print(f"HYPE for feed: {hype(feed):.6f}")
print(f"HYPE for vault: {hype(vault):.6f}")
print(f"HYPE for 20 markets: {hype(markets):.6f}")
print(f"HYPE total: {hype(total):.6f}")
PY
