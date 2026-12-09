import { useQuery } from "@tanstack/react-query";
import { settledFraction, type Hip4Kind } from "@/lib/hip4";
import type { Market } from "@/lib/markets";

type Hip4Body = {
  ok: true;
  quotes: Record<string, { yesMid: string; cents: number }>;
  settlements: Record<string, unknown>;
};

export function useHip4Mark(hlOutcome: number | undefined) {
  return useQuery({
    queryKey: ["hip4-mark", hlOutcome ?? "none"],
    enabled: hlOutcome != null && typeof window !== "undefined",
    staleTime: 8_000,
    retry: false,
    queryFn: async (): Promise<Hip4Body | { ok: false }> => {
      const response = await fetch(`/api/hip4?settle=${hlOutcome}`);
      if (!response.ok) return { ok: false };
      const body = (await response.json()) as Hip4Body | { ok: false };
      if (!body || body.ok !== true) return { ok: false };
      return body;
    },
  });
}

export function hip4Cents(market: Market | undefined, body: Hip4Body | { ok: false } | undefined): number | null {
  if (!market?.hip4 || !body || body.ok !== true) return null;
  const quote = body.quotes[String(market.hip4.hlOutcome)];
  return quote ? quote.cents : null;
}

function resolveLabel(settled: unknown): string | null {
  if (settled == null) return "HL not settled";
  const fraction = settledFraction(settled);
  if (fraction == null) return null;
  if (fraction === "1" || fraction === "1.0") return "HL settled Yes";
  if (fraction === "0" || fraction === "0.0") return "HL settled No";
  return `HL settled ${fraction}`;
}

export function Hip4Badge({ market }: { market: Market }) {
  const hip = market.hip4;
  const feed = useHip4Mark(hip?.hlOutcome);
  if (!hip) return null;
  const body = feed.data?.ok === true ? feed.data : null;
  const key = String(hip.hlOutcome);
  const settled = body && Object.prototype.hasOwnProperty.call(body.settlements, key) ? body.settlements[key] : undefined;
  const state = settled === undefined ? null : resolveLabel(settled);
  const label = `Mirrors HIP-4 #${hip.hlOutcome}`;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      {hip.appUrl ? (
        <a href={hip.appUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary">
          {label}
        </a>
      ) : (
        <span className="font-semibold text-fg">{label}</span>
      )}
      {state ? <span>{state}</span> : null}
      {hip.appUrl ? null : <span className="break-all">{hip.apiCite}</span>}
    </p>
  );
}

export type { Hip4Kind };
