/**
 * Pinned 0x contracts. A quote is not signed unless `transaction.to` and the
 * approval spender are on this list.
 *
 * AllowanceHolder (safe to hardcode), including Elysium and HyperEVM:
 * https://docs.0x.org/docs/core-concepts/contracts
 * https://github.com/0xProject/0x-settler/blob/master/README.md
 *   `0x0000000000001fF3684f28c67538d4D072C22734` — Cancun chains
 *   `0x0000000000005E88410CcDFaDe4a5EfaE4b49562` — Mantle (Shanghai)
 *
 * Settler and BridgeSettler (the cross-chain entry that performs Relay bridges)
 * from the dashboard the docs tell integrators to use:
 * https://contracts.0x.org/
 * https://docs.0x.org/docs/core-concepts/contracts (Option 2)
 * BridgeSettler is the Relay integration (`BRIDGE_ERC20_TO_RELAY` /
 * `BRIDGE_NATIVE_TO_RELAY`) in 0x-settler. The per-quote Relay solver address
 * is not an entry point we will sign.
 *
 * Spenders are AllowanceHolder only. The same docs say an allowance on Settler
 * loses funds.
 */

export const ALLOWANCE_HOLDER =
  "0x0000000000001fF3684f28c67538d4D072C22734" as const;
export const ALLOWANCE_HOLDER_MANTLE =
  "0x0000000000005E88410CcDFaDe4a5EfaE4b49562" as const;

/** Current taker Settler (`ownerOf(2)`) from https://contracts.0x.org/ */
const SETTLER: Record<number, `0x${string}`> = {
  1: "0xD2666EF1f105e504034cf87af517a121C59f46f4",
  10: "0x3E41fB68700E84F66Fb4Ee65367E45736CafC239",
  56: "0x3E62E6b1d3F22408F24f052b5451CDaeE061BAdc",
  137: "0x43570b7D5BA5A452EF0FD9c232f5Ad13Ec656404",
  999: "0xa91A9fAEDC9a2F097839D34164d2945dFCbFD127",
  8453: "0x7130a552999C7e2cae6B38F9336e90c457ABD47d",
  42161: "0x2a5DB34853e857B488E9bAC92F01A42370d685E6",
  43114: "0x178055c9f4Fc60BBDbfC7E6BD6D83474A5089187",
  99901: "0x5EA487f9191c1FceE8FDcd4ffd4D892C73F2A2dE",
};

/** BridgeSettler (`ownerOf(5)`), the Relay bridge entry, from https://contracts.0x.org/ */
const BRIDGE_SETTLER: Record<number, `0x${string}`> = {
  1: "0x4510E7bEb511b4bB163c79741d8272cd870ea693",
  10: "0x08b501E612119c789C8D98932f1862B6974e7Cd6",
  56: "0xB9a4e0a41bAae159596Fa6bd4e73d0dAFe3C15D8",
  137: "0x003fc30661575B62FC744ff2A5CA9b344db78B66",
  999: "0x2EF3B5036B6edE2cC10c183ab2EeA9F3B7Cb1944",
  8453: "0x7D19077317B7574Cd01AAFA143e5e09f0F4dF466",
  42161: "0x6E97bF7184eee5549A47319CCcc06e70E5a95e20",
  43114: "0xc7EF441d982CDEA012e2096C6f5E225a8F79249F",
  99901: "0x11612752EccF6eE757dD962010B78Fcc233369E9",
};

const HOLDERS = new Set(
  [ALLOWANCE_HOLDER, ALLOWANCE_HOLDER_MANTLE].map((item) => item.toLowerCase()),
);

function lower(value: string) {
  return value.toLowerCase();
}

export function allowanceHolderFor(chainId: number): `0x${string}` | null {
  if (chainId === 5000) return ALLOWANCE_HOLDER_MANTLE;
  if (SETTLER[chainId]) return ALLOWANCE_HOLDER;
  return null;
}

export function isAllowanceHolder(address: string): boolean {
  return HOLDERS.has(lower(address));
}

export function entrypointsFor(chainId: number): readonly `0x${string}`[] {
  const settler = SETTLER[chainId];
  const bridge = BRIDGE_SETTLER[chainId];
  const holder = allowanceHolderFor(chainId);
  if (!settler || !bridge || !holder) return [];
  return [holder, settler, bridge];
}

export function isOfficialEntrypoint(address: string): boolean {
  const needle = lower(address);
  if (HOLDERS.has(needle)) return true;
  for (const table of [SETTLER, BRIDGE_SETTLER]) {
    for (const value of Object.values(table)) {
      if (lower(value) === needle) return true;
    }
  }
  return false;
}

export function isSettlerTarget(chainId: number, address: string): boolean {
  const needle = lower(address);
  return (
    lower(SETTLER[chainId] ?? "") === needle || lower(BRIDGE_SETTLER[chainId] ?? "") === needle
  );
}
