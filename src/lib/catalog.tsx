import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { exchangeConfigured } from "@/lib/chains";
import { byCategory, getMarket, markets, searchMarkets, type Market } from "@/lib/markets";
import { readBoard } from "@/lib/onchain";
import { useBook } from "@/lib/book";

export type CatalogStatus = "ready" | "loading" | "error" | "unconfigured";

export type Catalog = {
  source: "demo" | "testnet";
  status: CatalogStatus;
  error?: string;
  markets: Market[];
  get: (id: string) => Market | undefined;
  search: (q: string) => Market[];
  byCategory: (slug: string) => Market[];
};

function searchOf(list: Market[], q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return list
    .filter((m) =>
      [m.title, m.tag, m.category, ...m.outcomes.map((o) => o.name)].join(" ").toLowerCase().includes(s),
    )
    .slice(0, 8);
}

function categoryOf(list: Market[], slug: string) {
  if (slug === "trending") return list.filter((m) => m.hot || m.live);
  if (slug === "live") return list.filter((m) => m.live);
  return list.filter((m) => m.category === slug);
}

export const demoCatalog: Catalog = {
  source: "demo",
  status: "ready",
  markets,
  get: getMarket,
  search: searchMarkets,
  byCategory,
};

const CatalogContext = createContext<Catalog>(demoCatalog);

export function useCatalog() {
  return useContext(CatalogContext);
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const mode = useBook((s) => s.mode);
  const { address } = useAccount();
  const query = useQuery({
    queryKey: ["polysium-board", address ?? "anon"],
    enabled: mode === "testnet" && exchangeConfigured,
    queryFn: () => readBoard(address),
    refetchInterval: 15_000,
    retry: 1,
  });

  const value = useMemo<Catalog>(() => {
    if (mode !== "testnet") return demoCatalog;
    if (!exchangeConfigured) {
      return {
        source: "testnet",
        status: "unconfigured",
        markets: [],
        error: "No exchange is configured for this deployment.",
        get: () => undefined,
        search: () => [],
        byCategory: () => [],
      };
    }
    if (query.isPending) {
      return {
        source: "testnet",
        status: "loading",
        markets: [],
        get: () => undefined,
        search: () => [],
        byCategory: () => [],
      };
    }
    if (query.isError) {
      const message = query.error instanceof Error ? query.error.message : "Could not read Elysium.";
      return {
        source: "testnet",
        status: "error",
        error: message,
        markets: [],
        get: () => undefined,
        search: () => [],
        byCategory: () => [],
      };
    }
    const list = query.data ?? [];
    return {
      source: "testnet",
      status: "ready",
      markets: list,
      get: (id) => list.find((m) => m.id === id),
      search: (q) => searchOf(list, q),
      byCategory: (slug) => categoryOf(list, slug),
    };
  }, [mode, query.isPending, query.isError, query.error, query.data]);

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
