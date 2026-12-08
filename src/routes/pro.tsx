import { createFileRoute } from "@tanstack/react-router";
import { ComingSoonPage } from "@/components/coming-soon";

export const Route = createFileRoute("/pro")({
  head: () => ({
    meta: [
      { title: "Pro · Polysium" },
      { name: "description", content: "Pro tools are not available yet." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <ComingSoonPage
      title="Pro"
      body="Pro tools are not available yet. At launch every trader pays the same fees."
    />
  ),
});
