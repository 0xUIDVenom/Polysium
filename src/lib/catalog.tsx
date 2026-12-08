import { createContext, useContext, useMemo, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { exchangeConfigured } from "@/lib/chains";
import { catalogRows } from "@/lib/catalog-source";
import { buildDemoMarkets, demoMode } from "@/lib/demo";
import { useDemoBook } from "@/lib/demo-book";
import type { Market } from "@/lib/markets";
import { readBoard } from "@/lib/onchain";

export type CatalogStatus = "ready" | "loading" | "error" | "unconfigured";

export type Catalog = {
  source: "chain" | "demo";
  status: CatalogStatus;
  error?: string;
  markets: Market[];
  get: (id: string) => Market | undefined;
  search: (q: string) => Market[];
  byCategory: (slug: string) => Market[];
  refetch: () => void;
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

const empty: Catalog = {
  source: "chain",
  status: "unconfigured",
  markets: [],
  get: () => undefined,
  search: () => [],
  byCategory: () => [],
  refetch: () => undefined,
};

const CatalogContext = createContext<Catalog>(empty);

export function useCatalog() {
  return useContext(CatalogContext);
}

export function CatalogProvider({ children }: { children: ReactNode }) {
  const { address } = useAccount();
  const positions = useDemoBook((s) => s.positions);
  const query = useQuery({
    queryKey: ["polysium-board", address ?? "anon"],
    enabled: exchangeConfigured && !demoMode,
    queryFn: () => readBoard(address),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
    retry: 1,
  });

  const value = useMemo<Catalog>(() => {
    if (demoMode) {
      const list = buildDemoMarkets(Date.now(), catalogRows()).map((market) => ({
        ...market,
        outcomes: market.outcomes.map((outcome, index) => {
          const held = positions.find((row) => row.marketId === market.id && row.outcome === index);
          return { ...outcome, shares: BigInt(Math.round((held?.shares ?? 0) * 1e6)) };
        }),
      }));
      return {
        source: "demo",
        status: "ready",
        markets: list,
        get: (id) => list.find((market) => market.id === id),
        search: (q) => searchOf(list, q),
        byCategory: (slug) => categoryOf(list, slug),
        refetch: () => undefined,
      };
    }
    if (!exchangeConfigured) return empty;
    if (query.isPending && !query.data) {
      return { ...empty, status: "loading" };
    }
    if (query.isError && !query.data) {
      return { ...empty, status: "error" };
    }
    const list = query.data ?? [];
    return {
      source: "chain",
      status: "ready",
      markets: list,
      get: (id) => list.find((m) => m.id === id),
      search: (q) => searchOf(list, q),
      byCategory: (slug) => categoryOf(list, slug),
      refetch: () => {
        void query.refetch();
      },
    };
  }, [positions, query]);

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
