import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { NotFound } from "@/components/not-found";
import { CallCard } from "@/components/social/ui";
import { ShareCardModal } from "@/components/social/share-card";
import { useCalls } from "@/lib/social/hooks";

export const Route = createFileRoute("/call/$id")({
  head: () => ({
    meta: [
      { title: "Call · Polysium" },
      { name: "description", content: "A call on Polysium. Not financial advice." },
    ],
  }),
  component: CallPage,
});

function CallPage() {
  const { id } = Route.useParams();
  const calls = useCalls();
  const [share, setShare] = useState(false);
  const call = (calls.data ?? []).find((item) => item.id === id);
  if (calls.isFetched && !call) return <NotFound />;
  if (!call) return <Shell><div className="shimmer h-40 rounded-xl" /></Shell>;
  return (
    <Shell>
      <div className="mx-auto max-w-2xl space-y-4">
        <CallCard call={call} />
        <Link to="/market/$id" params={{ id: call.marketId }} className="block rounded-xl border border-line p-3 text-sm hover:text-primary">
          Open the market
        </Link>
        <button className="h-10 rounded-lg border border-line px-3 text-sm" onClick={() => setShare(true)}>Share</button>
        {share ? <ShareCardModal call={call} onClose={() => setShare(false)} /> : null}
      </div>
    </Shell>
  );
}
