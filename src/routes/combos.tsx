import { createFileRoute } from "@tanstack/react-router";
import { ComingSoonPage } from "@/components/coming-soon";

export const Route = createFileRoute("/combos")({
  head: () => ({
    meta: [
      { title: "Combos · Polysium" },
      { name: "description", content: "Combos are not available yet." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <ComingSoonPage
      title="Combos"
      body="Combos let you combine outcomes into one position that pays only if every leg is correct. They are not available yet."
    />
  ),
});
