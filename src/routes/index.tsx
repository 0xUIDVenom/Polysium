import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { MarketCard } from "@/components/bits";
import { CategoryIcon } from "@/components/asset-icon";
import { useCatalog } from "@/lib/catalog";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Markets · Polysium" },
      { name: "description", content: "The prediction market for Elysium." },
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
  const [topic, setTopic] = useState("all");
  const live = catalog.markets;
  const cats = Array.from(new Set(live.map((m) => m.category)));
  const grid = live.filter((m) => topic === "all" || m.category === topic);

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight">Markets</h1>
        <p className="mt-1 text-sm text-muted">Prices are probabilities. A winning share pays 1 collateral unit.</p>
      </div>
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={topic === "all"} onClick={() => setTopic("all")} label="All" />
        {cats.map((slug) => (
          <Chip key={slug} active={topic === slug} onClick={() => setTopic(slug)} label={slug} />
        ))}
      </div>
      {catalog.status === "loading" ? <SkeletonGrid /> : null}
      {catalog.status === "error" ? (
        <div className="rounded-xl border border-line px-4 py-10 text-center">
          <p className="text-lg font-semibold">Couldn't load markets.</p>
          <button className="mt-4 h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => catalog.refetch()}>
            Retry
          </button>
        </div>
      ) : null}
      {catalog.status === "unconfigured" ? (
        <div className="rounded-xl border border-line px-4 py-10 text-center">
          <p className="text-lg font-semibold">Markets open soon.</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Follow{" "}
            <a className="underline" href="https://x.com/0xPolysium" target="_blank" rel="noreferrer">
              @0xPolysium
            </a>{" "}
            on X.
          </p>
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
