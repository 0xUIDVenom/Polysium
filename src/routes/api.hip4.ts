import { createFileRoute } from "@tanstack/react-router";
import { loadHip4 } from "@/lib/hip4-feed";

/** Server-side Hyperliquid read. The browser never calls api.hyperliquid.xyz. Cached 8s. */
export const Route = createFileRoute("/api/hip4")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const settle = (url.searchParams.get("settle") ?? "")
          .split(",")
          .map((part) => Number(part.trim()))
          .filter((id) => Number.isInteger(id) && id >= 0 && id < 1_000_000_000);
        const body = await loadHip4({ list: url.searchParams.get("list") === "1", settle });
        return Response.json(body, {
          headers: { "cache-control": "public, max-age=8" },
        });
      },
    },
  },
});
