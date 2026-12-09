import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Risk · Polysium" },
      { name: "description", content: "Polysium is beta software. You can lose what you deposit." },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <Shell>
      <article className="mx-auto max-w-2xl text-sm leading-relaxed text-muted">
        <p className="text-xs font-semibold tracking-wide text-[#c5ceff] uppercase">Draft</p>
        <h1 className="mt-2 text-3xl font-semibold text-fg">Risk disclosure</h1>
        <p className="mt-4">
          This page is a working draft and is not legal advice. Counsel has not reviewed it. The full draft lives in the repository at docs/team/terms.md.
        </p>
        <p className="mt-3">Polysium is beta software. No outside review of these contracts is published. A share can pay 0. The resolver is a team-controlled address. There is no dispute module. The team can pause trading. Caps limit size. They do not prevent loss inside the cap.</p>
        <p className="mt-3">You use your own wallet. Polysium does not hold your keys and will not ask for a seed phrase. The only official X account is @0x_Polysium.</p>
      </article>
    </Shell>
  );
}
