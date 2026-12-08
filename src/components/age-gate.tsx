import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { AGE_KEY, isTermsPath, readAgeChoice, type AgeChoice } from "@/lib/age";

const COPY =
  "You must be 18+ (or the legal age in your country) to use Polysium. Prediction markets may be restricted where you live. By continuing you confirm you are of age and allowed to use the service.";

export function AgeGate({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [choice, setChoice] = useState<AgeChoice>("ask");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setChoice(readAgeChoice(window.localStorage.getItem(AGE_KEY)));
    setReady(true);
  }, []);

  function choose(next: "enter" | "leave") {
    window.localStorage.setItem(AGE_KEY, next);
    setChoice(next);
  }

  if (isTermsPath(path)) return children;
  if (!ready || choice === "enter") return children;
  if (choice === "leave") return <Left onEnter={() => choose("enter")} />;

  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4 text-fg">
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-6"
        role="dialog"
        aria-labelledby="age-title"
        aria-modal="true"
      >
        <p className="text-xs font-semibold tracking-wide text-glow uppercase">Polysium</p>
        <h1 id="age-title" className="mt-2 text-2xl font-semibold">
          Adults only
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{COPY}</p>
        <p className="mt-3 text-sm">
          <Link to="/terms" className="text-glow underline">
            Risk disclosure
          </Link>
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            className="h-11 flex-1 rounded-lg bg-primary text-sm font-semibold text-primary-ink"
            onClick={() => choose("enter")}
          >
            I'm 18+, enter
          </button>
          <button
            className="h-11 flex-1 rounded-lg border border-line text-sm font-semibold"
            onClick={() => choose("leave")}
          >
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}

function Left({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4 text-center text-fg">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold">You left Polysium</h1>
        <p className="mt-3 text-sm text-muted">
          Polysium is for adults. You can read the risk disclosure, or enter if you are 18 or older.
        </p>
        <div className="mt-5 flex flex-col items-center gap-3">
          <Link to="/terms" className="text-sm text-glow underline">
            Risk disclosure
          </Link>
          <button className="h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-ink" onClick={onEnter}>
            I'm 18+, enter
          </button>
        </div>
      </div>
    </div>
  );
}
