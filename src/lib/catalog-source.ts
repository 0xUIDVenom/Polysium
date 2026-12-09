import launch from "../data/launch-catalog.json" with { type: "json" };
import { pickCatalogRows, type LaunchMarket } from "@/lib/demo";

type CatalogFile = { markets?: LaunchMarket[] };

/**
 * Full board file. Drop `src/data/markets.json` in with `{ "markets": [...] }`
 * using the same fields as launch-catalog.json (about 50 markets per category
 * is the expected size). Until that file exists, the launch set is the board.
 */
const bundled = import.meta.glob("../data/markets.json", {
  eager: true,
  import: "default",
}) as Record<string, CatalogFile>;

export function catalogRows(): LaunchMarket[] {
  return pickCatalogRows(bundled["../data/markets.json"]?.markets, launch.markets as LaunchMarket[]);
}
