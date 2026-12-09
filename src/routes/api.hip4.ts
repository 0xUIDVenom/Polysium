import { createFileRoute } from "@tanstack/react-router";
import { hip4RateLimit, loadHip4 } from "@/lib/hip4-feed";

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** Server-side Hyperliquid read. The browser never calls api.hyperliquid.xyz. */
export const Route = createFileRoute("/api/hip4")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hip4RateLimit.allow(clientKey(request))) {
          return Response.json({ ok: false }, { status: 429, headers: { "cache-control": "no-store" } });
        }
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
