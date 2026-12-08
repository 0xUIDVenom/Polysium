const ASSETS = [
  "btc",
  "eth",
  "sol",
  "usdc",
  "bnb",
  "xrp",
  "doge",
  "avax",
  "link",
  "hype",
  "khype",
  "kinetiq",
  "elysium",
] as const;

export type AssetKey = (typeof ASSETS)[number];

export const CATEGORY_ICONS: Record<string, string> = {
  crypto: "/icons/categories/crypto.svg",
  culture: "/icons/categories/culture.svg",
  elysium: "/icons/categories/elysium.svg",
  macro: "/icons/categories/macro.svg",
  economics: "/icons/categories/macro.svg",
  finance: "/icons/categories/macro.svg",
  commodities: "/icons/categories/commodities.svg",
  politics: "/icons/categories/politics.svg",
  elections: "/icons/categories/elections.svg",
  sports: "/icons/categories/sports.svg",
  climate: "/icons/categories/climate.svg",
  mentions: "/icons/categories/mentions.svg",
  tech: "/icons/categories/tech.svg",
};

export const GENERIC_ICON = "/icons/categories/general.svg";

export function assetKey(blob: string): AssetKey | null {
  if (/\bkhype\b/.test(blob)) return "khype";
  if (/\b(btc|bitcoin)\b/.test(blob)) return "btc";
  if (/\b(eth|ether)\b/.test(blob)) return "eth";
  if (/\bsol(ana)?\b/.test(blob)) return "sol";
  if (/\busdc\b/.test(blob)) return "usdc";
  if (/\bbnb\b/.test(blob)) return "bnb";
  if (/\bxrp\b/.test(blob)) return "xrp";
  if (/\b(doge|dogecoin)\b/.test(blob)) return "doge";
  if (/\b(avax|avalanche)\b/.test(blob)) return "avax";
  if (/\b(link|chainlink)\b/.test(blob)) return "link";
  if (/\bhype\b/.test(blob)) return "hype";
  if (/\b(kntq|kinetiq)\b/.test(blob)) return "kinetiq";
  if (/\belysium\b/.test(blob)) return "elysium";
  return null;
}

export function marketIcon(market: {
  id: string;
  title: string;
  tag: string;
  category: string;
  image?: string;
}): {
  src: string;
  crop: boolean;
} {
  if (market.image && market.image.startsWith("/icons/")) return { src: market.image, crop: false };
  const blob = `${market.id} ${market.title} ${market.tag} ${market.category}`.toLowerCase();
  const key = assetKey(blob);
  if (key) return { src: `/icons/assets/${key}.svg`, crop: key === "elysium" };
  return { src: CATEGORY_ICONS[market.category] ?? GENERIC_ICON, crop: false };
}
