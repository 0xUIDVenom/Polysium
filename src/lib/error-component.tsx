import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { Mark } from "@/components/mark";

export function AppErrorComponent({ error }: ErrorComponentProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg px-6 text-center text-fg">
      <Mark className="mark-glow size-12" title="Polysium" />
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      {import.meta.env.DEV && error instanceof Error && error.message ? (
        <p className="max-w-md text-sm break-words text-muted">{error.message}</p>
      ) : null}
      <div className="flex gap-2">
        <button className="h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={() => window.location.reload()}>
          Reload
        </button>
        <Link to="/" className="inline-flex h-11 items-center rounded-lg border border-line px-5 text-sm font-semibold">
          Back to markets
        </Link>
      </div>
    </main>
  );
}
