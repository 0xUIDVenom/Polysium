import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";

export const Route = createFileRoute("/cover")({ component: CoverPage });

const covers = [
  {
    id: "gulf-storm",
    title: "Storm cover",
    body: "Buy Yes on a major Gulf landfall if a shutdown week would cost you more than the premium.",
  },
  {
    id: "brent-90",
    title: "Fuel cover",
    body: "A Brent-above-90 contract pays when the barrel runs hot. Size it like a deductible.",
  },
  {
    id: "funding-gap",
    title: "Shutdown cover",
    body: "If a funding gap stops a contract you depend on, the long-gap strikes are the hedge.",
  },
];

function CoverPage() {
  return (
    <Shell>
      <p className="text-xs font-semibold tracking-wide text-primary uppercase">Cover</p>
      <h1 className="mt-2 max-w-xl text-4xl font-semibold tracking-tight">Hedge a date, not a portfolio.</h1>
      <p className="mt-3 max-w-xl text-muted">
        Same contracts as the board. Cover is just a way to read them: you pay the premium in cents, and the contract pays a dollar if the event hits.
      </p>
      <div className="mt-8 grid gap-3 md:grid-cols-3">
        {covers.map((c) => (
          <Link key={c.id} to="/market/$id" params={{ id: c.id }} className="rounded-3xl border border-line bg-surface p-5 hover:bg-surface-2">
            <h2 className="text-xl font-semibold">{c.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{c.body}</p>
            <p className="mt-4 text-sm font-semibold text-primary">Open contract</p>
          </Link>
        ))}
      </div>
    </Shell>
  );
}
