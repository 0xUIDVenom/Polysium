import { createFileRoute } from "@tanstack/react-router";

/** Server-side 0x price and quote proxy. The API key stays in this process. */
export const Route = createFileRoute("/api/zerox")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { proxyZeroEx } = await import("@/lib/zerox.server");
        return proxyZeroEx(request);
      },
    },
  },
});
