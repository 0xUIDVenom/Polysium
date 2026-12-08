import type { Market } from "@/lib/markets";
import { CATEGORY_ICONS, marketIcon } from "@/lib/market-icon";

export function CategoryIcon({ slug, className = "size-4" }: { slug: string; className?: string }) {
  const src = CATEGORY_ICONS[slug] ?? "/icons/categories/general.svg";
  return <img src={src} alt="" className={`${className} shrink-0`} />;
}

export function AssetIcon({ market, className = "size-8" }: { market: Market; className?: string }) {
  const icon = marketIcon(market);
  const frame = `${className} shrink-0 rounded-lg ${market.iconMono ? "brightness-0 invert" : ""}`;
  if (icon.crop) {
    return <img src={icon.src} alt="" className={`${frame} object-cover object-left`} />;
  }
  return <img src={icon.src} alt="" className={`${frame} object-cover`} />;
}
