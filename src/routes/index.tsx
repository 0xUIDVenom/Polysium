import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { MarketCard } from "@/components/bits";
import { CategoryIcon } from "@/components/asset-icon";
import { useCatalog } from "@/lib/catalog";
import { useBook } from "@/lib/book";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Markets · Polysium" },
      { name: "description", content: "Outcome markets on Elysium. Fully collateralized. Beta." },
    ],
  }),
  component: Home,
});

function Home() {
  return (
    <Shell>
      <HomeBoard />
    </Shell>
  );
}

function HomeBoard() {
  const catalog = useCatalog();
  const mode = useBook((s) => s.mode);
  const setMode = useBook((s) => s.setMode);
  const [topic, setTopic] = useState("all");
  const live = catalog.markets.filter((m) => m.kind !== "perp");
  const cats = Array.from(new Set(live.map((m) => m.category)));
  const grid = live.filter((m) => topic === "all" || m.category === topic);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Markets</h1>
          <p className="mt-1 text-sm text-muted">Prices are probabilities. A winning share pays 1 collateral unit.</p>
        </div>
        {mode === "demo" ? (
          <button className="h-9 rounded-lg border border-line px-3 text-sm" onClick={() => setMode("testnet")}>
            Leave sample board
          </button>
        ) : null}
      </div>
      {mode === "demo" ? (
        <p className="mb-4 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-muted">
          Sample board. These markets are not onchain.
        </p>
      ) : null}
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={topic === "all"} onClick={() => setTopic("all")} label="All" />
        {cats.map((slug) => (
          <Chip key={slug} active={topic === slug} onClick={() => setTopic(slug)} label={slug} />
        ))}
      </div>
      {catalog.status === "loading" ? <SkeletonGrid /> : null}
      {catalog.status === "error" ? (
        <p className="rounded-xl border border-line px-4 py-8 text-sm text-muted">
          Could not read Elysium. {catalog.error}
        </p>
      ) : null}
      {catalog.status === "unconfigured" ? (
        <div className="rounded-xl border border-line px-4 py-10 text-center">
          <p className="text-lg font-semibold">No exchange configured</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Set the testnet exchange and collateral addresses to load onchain markets. You can open a labeled sample board in the meantime.
          </p>
          <button className="mt-5 h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => setMode("demo")}>
            Show sample board
          </button>
        </div>
      ) : null}
      {catalog.status === "ready" && grid.length === 0 ? (
        <p className="rounded-xl border border-line px-4 py-10 text-center text-sm text-muted">No markets in this filter.</p>
      ) : null}
      {catalog.status === "ready" && grid.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {grid.map((m) => (
            <MarketCard key={m.id} market={m} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium capitalize ${active ? "bg-fg text-bg" : "bg-surface text-muted"}`}
    >
      {label !== "All" ? <CategoryIcon slug={label} className="size-4" /> : null}
      {label}
    </button>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="h-44 animate-pulse rounded-xl border border-line bg-surface" />
      ))}
    </div>
  );
}
