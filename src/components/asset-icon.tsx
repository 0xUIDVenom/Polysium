import type { Market } from "@/lib/markets";
import { USE_PARTNER_LOGOS } from "@/lib/brand";

const ASSET_ICONS = ["btc", "eth", "sol", "usdc", "bnb", "xrp", "doge", "avax", "link"] as const;

const CATEGORY_ICONS: Record<string, string> = {
  crypto: "/icons/categories/crypto.svg",
  culture: "/icons/categories/culture.svg",
  elysium: "/icons/categories/elysium.svg",
  macro: "/icons/categories/macro.svg",
  economics: "/icons/categories/macro.svg",
  finance: "/icons/categories/macro.svg",
  commodities: "/icons/categories/macro.svg",
  politics: "/icons/categories/politics.svg",
  elections: "/icons/categories/politics.svg",
  sports: "/icons/categories/sports.svg",
};

function assetKey(blob: string): string | null {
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
  if (/\b(kntq|kinetiq|elysium)\b/.test(blob)) return "kinetiq";
  return null;
}

function Monogram({ letters, className }: { letters: string; className: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#12141c" stroke="#8B9CFF" strokeWidth="1.2" />
      <text x="16" y="20" textAnchor="middle" fontSize="11" fontFamily="Instrument Sans, sans-serif" fill="#e7ebff" fontWeight="650">
        {letters}
      </text>
    </svg>
  );
}

export function CategoryIcon({ slug, className = "size-4" }: { slug: string; className?: string }) {
  const src = CATEGORY_ICONS[slug];
  if (!src) return null;
  return <img src={src} alt="" className={`${className} shrink-0`} />;
}

export function AssetIcon({ market, className = "size-8" }: { market: Market; className?: string }) {
  const blob = `${market.id} ${market.title} ${market.tag} ${market.category}`.toLowerCase();
  const key = assetKey(blob);
  const frame = `${className} shrink-0 rounded-lg`;
  if (key && (ASSET_ICONS as readonly string[]).includes(key)) {
    return <img src={`/icons/assets/${key}.svg`} alt="" className={frame} />;
  }
  if (key === "hype" || key === "kinetiq") {
    if (USE_PARTNER_LOGOS) {
      return <img src={`/icons/assets/${key}.svg`} alt="" className={frame} />;
    }
    return <Monogram letters={key === "hype" ? "HY" : "KQ"} className={frame} />;
  }
  const category = CATEGORY_ICONS[market.category];
  if (category) {
    return (
      <span className={`grid place-items-center rounded-lg bg-surface-2 ${className}`}>
        <CategoryIcon slug={market.category} className="size-5" />
      </span>
    );
  }
  const letters = (market.tag || market.title).replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || "PS";
  return <Monogram letters={letters} className={frame} />;
}
