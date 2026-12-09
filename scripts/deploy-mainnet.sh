#!/usr/bin/env bash
# Owner-run Elysium mainnet helper. This script never reads a raw private key
# and never adds --broadcast unless you pass ledger or interactive.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/contracts"

if [[ -n "${PRIVATE_KEY:-}" ]]; then
  echo "Refusing to run: PRIVATE_KEY is set. Use --ledger or --interactive. Unset PRIVATE_KEY first." >&2
  exit 1
fi

export CONFIRM_MAINNET="${CONFIRM_MAINNET:-polysium-mainnet-99901}"
export QUOTE_TOKEN="${QUOTE_TOKEN:-0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65}"

for required in OWNER RESOLVER SEED MARKET_CAP WALLET_CAP GLOBAL_CAP; do
  if [[ -z "${!required:-}" ]]; then
    echo "Refusing: $required is required on mainnet. See docs/DEPLOY-MAINNET.md." >&2
    exit 1
  fi
done

RPC="${RPC_URL:-https://rpc.elysium.kinetiq.xyz}"
VERIFIER_URL="${ELYSIUM_VERIFIER_URL:-https://elysium.kinetiq.xyz/explorer/api}"
MODE="${1:-dry-run}"
SIGN=()
BROADCAST=()
VERIFY=()

case "$MODE" in
  dry-run)
    export DRY_RUN=true
    export WRITE_DEPLOYMENT=false
    ;;
  ledger)
    export DRY_RUN=false
    export WRITE_DEPLOYMENT=true
    SIGN=(--ledger)
    BROADCAST=(--broadcast)
    VERIFY=(--verify --verifier-url "$VERIFIER_URL")
    ;;
  interactive)
    export DRY_RUN=false
    export WRITE_DEPLOYMENT=true
    SIGN=(--interactive)
    BROADCAST=(--broadcast)
    VERIFY=(--verify --verifier-url "$VERIFIER_URL")
    ;;
  *)
    echo "Usage: scripts/deploy-mainnet.sh {dry-run|ledger|interactive} [markets]" >&2
    exit 1
    ;;
esac

TARGET="script/DeployMainnet.s.sol:DeployMainnet"
if [[ "${2:-}" == "markets" ]]; then
  TARGET="script/CreateMainnetMarkets.s.sol:CreateMainnetMarkets"
  if [[ -z "${MARKETS:-}" && -z "${TIER:-}" ]]; then
    echo "Set MARKETS=id1,id2 or TIER=0. Refusing to create every market." >&2
    exit 1
  fi
  if [[ "$MODE" != "dry-run" && -z "${EXCHANGE:-}" ]]; then
    echo "Set EXCHANGE to the deployed exchange address before creating markets." >&2
    exit 1
  fi
fi

echo "Mode: $MODE"
echo "Script: $TARGET"
echo "Quote: $QUOTE_TOKEN"
echo "Global cap (6 dp): $GLOBAL_CAP"
echo "Wallet cap (6 dp): $WALLET_CAP"
echo "Market cap (6 dp): $MARKET_CAP"
echo "Seed (6 dp): $SEED"
echo "This does not use a private key from the environment."

if [[ "$MODE" == "dry-run" ]]; then
  SENDER="${SENDER:-0x1111111111111111111111111111111111111111}"
  forge script "$TARGET" --fork-url "$RPC" --sender "$SENDER" -vv
else
  forge script "$TARGET" --rpc-url "$RPC" "${SIGN[@]}" "${BROADCAST[@]}" "${VERIFY[@]}"
fi
