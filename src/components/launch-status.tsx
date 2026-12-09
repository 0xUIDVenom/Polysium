import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { activeChain, chainTarget, mainnetBeta } from "@/lib/chains";
import {
  parseTokenConfig,
  shortenCa,
  tokenExplorerUrl,
  tokenLabel,
  type TokenConfig,
} from "@/lib/token";

async function loadTokenConfig(): Promise<TokenConfig> {
  try {
    const base = import.meta.env.BASE_URL || "/";
    const response = await fetch(`${base}token.json`, { cache: "no-store" });
    if (!response.ok) return parseTokenConfig(null);
    return parseTokenConfig(await response.json());
  } catch {
    return parseTokenConfig(null);
  }
}

function useTokenConfig() {
  return useQuery({
    queryKey: ["polysium-token"],
    queryFn: loadTokenConfig,
    enabled: typeof window !== "undefined",
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function NetworkIndicator() {
  const mainnet = chainTarget === "mainnet";
  return (
    <span className="hidden h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11px] font-semibold tracking-wide text-muted md:inline-flex">
      <span className={`size-1.5 rounded-full ${mainnet ? "bg-up" : "bg-faint"}`} aria-hidden />
      {activeChain.name}
      <span className="font-medium text-faint">·</span>
      {mainnet ? "Mainnet" : "Testnet"}
    </span>
  );
}

export function MainnetBetaBadge() {
  if (!mainnetBeta) return null;
  return (
    <span className="inline-flex h-7 shrink-0 items-center rounded-full border border-glow/35 bg-primary/15 px-2 text-[10px] font-semibold tracking-wide whitespace-nowrap text-glow sm:px-2.5 sm:text-[11px]">
      Mainnet beta · low caps
    </span>
  );
}

export function TokenCa() {
  const query = useTokenConfig();
  const config = query.data;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!config) {
    return (
      <span
        className="inline-flex h-7 min-w-0 items-center truncate rounded-full border border-line bg-surface px-2 text-[10px] font-semibold text-faint sm:px-2.5 sm:text-[11px]"
        aria-busy="true"
      >
        $POLYSIUM
      </span>
    );
  }

  const label = tokenLabel(config.symbol);
  if (!config.ca) {
    return (
      <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2 text-[10px] sm:gap-2 sm:px-2.5 sm:text-[11px]">
        <span className="shrink-0 font-semibold text-fg">{label}</span>
        <span className="shrink-0 font-medium tracking-wide whitespace-nowrap text-faint">CA: COMING SOON</span>
      </span>
    );
  }

  const ca = config.ca;
  const href = tokenExplorerUrl(config.explorer, ca);
  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface pr-1 pl-2 text-[10px] sm:pl-2.5 sm:text-[11px]">
      <span className="shrink-0 font-semibold text-fg">{label}</span>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title={ca}
        className="shrink-0 font-mono whitespace-nowrap text-glow hover:underline"
      >
        {shortenCa(ca)}
      </a>
      <button
        type="button"
        aria-label={copied ? "Copied contract address" : "Copy contract address"}
        className="grid size-6 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
        onClick={() => {
          void navigator.clipboard.writeText(ca).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        {copied ? <Check className="size-3.5 text-up" /> : <Copy className="size-3.5" />}
      </button>
      {config.tradeUrl ? (
        <a
          href={config.tradeUrl}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded-full px-1.5 font-semibold whitespace-nowrap text-glow hover:underline"
        >
          Trade
        </a>
      ) : null}
    </span>
  );
}

export function LaunchMarks({
  token = false,
  className = "",
}: {
  token?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex w-max flex-nowrap items-center gap-1.5 sm:gap-2 md:w-auto md:min-w-0 ${className}`}>
      <NetworkIndicator />
      <MainnetBetaBadge />
      {token ? <TokenCa /> : null}
    </div>
  );
}
