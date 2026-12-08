import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { HomeBoard } from "@/components/board";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Markets · Polysium" },
      { name: "description", content: "The prediction market for Elysium." },
    ],
  }),
  component: () => (
    <Shell>
      <HomeBoard />
    </Shell>
  ),
});
