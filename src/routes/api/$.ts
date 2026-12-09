import { createFileRoute } from "@tanstack/react-router";
import { handleSocialRequest } from "@/server/social/http";

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: {
      ANY: async ({ request }) => handleSocialRequest(request),
    },
  },
});
