import { Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { Mark } from "@/components/mark";

export function ComingSoonPage({ title, body }: { title: string; body: string }) {
  return (
    <Shell>
      <div className="mx-auto flex max-w-lg flex-col items-center py-16 text-center">
        <Mark className="mark-glow size-14" title="Polysium" />
        <p className="mt-6 text-xs font-semibold tracking-wide text-[#c5ceff] uppercase">Coming soon</p>
        <h1 className="mt-2 text-3xl font-semibold">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{body}</p>
        <a
          href="https://x.com/0x_Polysium"
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink"
        >
          Follow @0x_Polysium on X
        </a>
        <Link to="/" className="mt-3 text-sm font-semibold text-muted hover:text-fg">
          Back to markets
        </Link>
      </div>
    </Shell>
  );
}
