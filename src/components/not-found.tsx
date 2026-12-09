import { Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";

export function NotFound() {
  return (
    <Shell>
      <div className="py-20 text-center">
        <p className="text-sm font-semibold text-[#c5ceff]">404</p>
        <h1 className="mt-2 text-3xl font-semibold">Page not found</h1>
        <p className="mt-2 text-sm text-muted">That route is not on Polysium.</p>
        <Link to="/" className="mt-6 inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink">
          Back to markets
        </Link>
      </div>
    </Shell>
  );
}
