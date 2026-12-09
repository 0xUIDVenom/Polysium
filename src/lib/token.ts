/** Runtime token file. The site fetches `/token.json`; it is not bundled. */

const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const HTTP_URL = /^https?:\/\//i;

export type TokenConfig = {
  symbol: string;
  /** Valid 0x address, or null when missing or invalid. */
  ca: `0x${string}` | null;
  explorer: string;
  tradeUrl: string | null;
};

export function parseTokenConfig(input: unknown): TokenConfig {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const rawSymbol = typeof row.symbol === "string" ? row.symbol.trim().replace(/^\$+/, "") : "";
  const symbol = rawSymbol || "POLYSIUM";
  const rawCa = typeof row.ca === "string" ? row.ca.trim() : "";
  const ca = EVM_ADDRESS.test(rawCa) ? (rawCa as `0x${string}`) : null;
  const rawExplorer = typeof row.explorer === "string" ? row.explorer.trim() : "";
  const explorer = HTTP_URL.test(rawExplorer)
    ? rawExplorer
    : "https://elysium.kinetiq.xyz/explorer/address/";
  const rawTrade = typeof row.tradeUrl === "string" ? row.tradeUrl.trim() : "";
  const tradeUrl = HTTP_URL.test(rawTrade) ? rawTrade : null;
  return { symbol, ca, explorer, tradeUrl };
}

export function tokenLabel(symbol: string) {
  const bare = symbol.trim().replace(/^\$+/, "") || "POLYSIUM";
  return `$${bare}`;
}

/** `0x` + 4 hex + ellipsis + last 4. */
export function shortenCa(ca: string) {
  return `${ca.slice(0, 6)}…${ca.slice(-4)}`;
}

/** Join the explorer base and the address. A missing slash is inserted. */
export function tokenExplorerUrl(explorer: string, ca: string) {
  if (!explorer) return ca;
  return explorer.endsWith("/") ? `${explorer}${ca}` : `${explorer}/${ca}`;
}
