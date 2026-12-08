import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { CallCard, TopCallersCard } from "@/components/social/ui";
import { useFeed } from "@/lib/social/hooks";

export const Route = createFileRoute("/feed")({
  head: () => ({ meta: [{ title: "Feed · Polysium" }] }),
  component: FeedPage,
});

function FeedPage() {
  const [mode, setMode] = useState<"following" | "global">("global");
  const feed = useFeed(mode);
  const rows = feed.data ?? [];
  return (
    <Shell>
      <div className="mx-auto max-w-2xl">
        <h1 className="text-2xl font-semibold">Feed</h1>
        <div className="mt-3 flex gap-2 text-sm">
          <button className={mode === "following" ? "font-semibold" : "text-muted"} onClick={() => setMode("following")}>Following</button>
          <button className={mode === "global" ? "font-semibold" : "text-muted"} onClick={() => setMode("global")}>Global</button>
        </div>
        <div className="mt-4 space-y-3">
          {rows.map((call) => <CallCard key={call.id} call={call} />)}
          {!rows.length && mode === "following" ? <TopCallersCard /> : null}
          {!rows.length && mode === "global" ? <p className="text-sm text-muted">No posts from people you can verify. Follow a wallet after you connect.</p> : null}
        </div>
      </div>
    </Shell>
  );
}
