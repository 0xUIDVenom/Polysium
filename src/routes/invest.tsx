import { createFileRoute } from "@tanstack/react-router";
import { ComingSoonPage } from "@/components/coming-soon";

export const Route = createFileRoute("/invest")({
  head: () => ({
    meta: [
      { title: "Perps · Polysium" },
      { name: "description", content: "Perps are not available on Polysium yet." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <ComingSoonPage
      title="Perps"
      body="Perpetual markets are not available on Polysium yet. Outcome markets are live first, and they have no leverage and no liquidation."
    />
  ),
});
