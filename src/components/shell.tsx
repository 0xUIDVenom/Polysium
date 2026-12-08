import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown, Menu, Search, X } from "lucide-react";
import { useAccount, useConnect, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { CATEGORIES, categoryLabel } from "@/lib/markets";
import { activeChain, COLLATERAL_SYMBOL } from "@/lib/chains";
import { CatalogProvider, useCatalog } from "@/lib/catalog";
import { useConnectDialog } from "@/lib/connect";
import { demoMode } from "@/lib/demo";
import { useDemoBook } from "@/lib/demo-book";
import { namedWallets } from "@/lib/wagmi";
import { Mark } from "@/components/mark";
import { CategoryIcon } from "@/components/asset-icon";

const primaryLinks = [
  { to: "/" as const, label: "Trending" },
  { to: "/c/$slug" as const, slug: "live", label: "Live", badge: "Live" },
  { to: "/c/$slug" as const, slug: "sports", label: "Sports" },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <CatalogProvider>
      <Frame>{children}</Frame>
    </CatalogProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const catalog = useCatalog();
  const { address, isConnected, chainId } = useAccount();
  const { switchChain } = useSwitchChain();
  const connectOpen = useConnectDialog((s) => s.open);
  const setConnectOpen = useConnectDialog((s) => s.setOpen);
  const [q, setQ] = useState("");
  const [nav, setNav] = useState(false);
  const [more, setMore] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const hits = useMemo(() => catalog.search(q), [catalog, q]);
  const wrongNetwork = isConnected && chainId !== activeChain.id;
  const explorer = activeChain.blockExplorers.default.url;

  return (
    <div className="min-h-screen bg-bg text-fg pb-16 md:pb-0">
      <div className="bg-primary px-4 py-2 text-center text-xs font-semibold text-primary-ink">
        Polysium is in beta on Elysium. Contracts are unaudited; deposits are capped.{" "}
        <Link to="/docs" className="underline">Docs</Link>
      </div>
      <header className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
          <button
            className="grid size-10 place-items-center rounded-full md:hidden"
            onClick={() => setNav((v) => !v)}
            aria-label={nav ? "Close menu" : "Open menu"}
          >
            {nav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <Mark className="mark-glow size-7" title="Polysium" />
            <span className="hidden font-semibold sm:inline">Polysium</span>
            <span className="rounded-md bg-[#7B8BFA]/20 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#c5ceff] uppercase">Beta</span>
            {demoMode ? (
              <span className="rounded-md border border-line px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted uppercase">Demo</span>
            ) : null}
          </Link>
          <nav className="ml-2 hidden items-center gap-1 md:flex" aria-label="Primary">
            <Link to="/" className={`px-2 py-2 text-sm font-semibold ${path === "/" ? "text-fg" : "text-muted"}`}>Markets</Link>
            <Link to="/portfolio" className={`px-2 py-2 text-sm font-semibold ${path.startsWith("/portfolio") ? "text-fg" : "text-muted"}`}>Portfolio</Link>
            <Link to="/invest" className="px-2 py-2 text-sm font-semibold text-muted">Perps <span className="ml-1 rounded bg-surface-2 px-1 py-0.5 text-[10px]">Soon</span></Link>
            <Link to="/combos" className="px-2 py-2 text-sm font-semibold text-muted">Combos <span className="ml-1 rounded bg-surface-2 px-1 py-0.5 text-[10px]">Soon</span></Link>
            <Link to="/pro" className="px-2 py-2 text-sm font-semibold text-muted">Pro <span className="ml-1 rounded bg-surface-2 px-1 py-0.5 text-[10px]">Soon</span></Link>
            <Link to="/docs" className="px-2 py-2 text-sm font-semibold text-muted">Docs</Link>
          </nav>
          <div className="relative ml-auto hidden min-w-0 flex-1 md:block md:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search markets"
              suppressHydrationWarning
              className="h-10 w-full rounded-xl border border-line bg-surface pr-4 pl-10 text-sm outline-none placeholder:text-faint focus:border-primary"
            />
            {q && hits.length > 0 ? <Hits hits={hits} onPick={() => setQ("")} /> : null}
          </div>
          <div className="ml-auto flex items-center gap-2 md:ml-3">
            {wrongNetwork ? (
              <button
                onClick={() => switchChain({ chainId: activeChain.id })}
                className="h-10 rounded-lg bg-down px-4 text-sm font-semibold text-white"
              >
                Wrong network
              </button>
            ) : isConnected && address ? (
              <div className="relative">
                <button
                  onClick={() => setAccountOpen((v) => !v)}
                  className="h-10 rounded-lg border border-line px-3 text-sm font-semibold tabular-nums"
                >
                  {address.slice(0, 6)}…{address.slice(-4)}
                </button>
                {accountOpen ? (
                  <div className="absolute right-0 z-50 mt-2 w-52 rounded-xl border border-line bg-surface p-2 text-sm">
                    <button
                      className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2"
                      onClick={() => {
                        void navigator.clipboard.writeText(address);
                        setAccountOpen(false);
                      }}
                    >
                      Copy address
                    </button>
                    <a
                      className="block rounded-lg px-3 py-2 hover:bg-surface-2"
                      href={`${explorer}/address/${address}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View on explorer
                    </a>
                    <Link to="/portfolio" className="block rounded-lg px-3 py-2 hover:bg-surface-2" onClick={() => setAccountOpen(false)}>
                      Portfolio
                    </Link>
                    <DisconnectRow onDone={() => setAccountOpen(false)} />
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                onClick={() => setConnectOpen(true)}
                className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink"
              >
                Connect
              </button>
            )}
          </div>
        </div>
        <div className="no-scrollbar mx-auto hidden max-w-7xl items-center gap-1 overflow-x-auto px-4 pb-2 md:flex">
          <div className="flex w-max items-center gap-1 pr-6">
            {primaryLinks.map((l) =>
              l.to === "/" ? (
                <Link key={l.label} to="/" className="shrink-0 px-2 py-2 text-sm font-medium text-fg">
                  {l.label}
                </Link>
              ) : (
                <Link
                  key={l.label}
                  to="/c/$slug"
                  params={{ slug: l.slug! }}
                  className="inline-flex shrink-0 items-center gap-1 px-2 py-2 text-sm text-muted hover:text-fg"
                >
                  {l.label}
                  {l.badge ? (
                    <span className="rounded-md bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-ink">{l.badge}</span>
                  ) : null}
                </Link>
              ),
            )}
            <span className="mx-2 h-4 w-px shrink-0 bg-line" />
            {CATEGORIES.filter((c) => !["trending", "live", "mentions", "climate", "commodities"].includes(c.slug)).map((c) => (
              <Link
                key={c.slug}
                to="/c/$slug"
                params={{ slug: c.slug }}
                className={`inline-flex shrink-0 items-center gap-1.5 px-2 py-2 text-sm whitespace-nowrap ${
                  path === `/c/${c.slug}` ? "font-semibold text-fg" : "text-muted hover:text-fg"
                }`}
              >
                <CategoryIcon slug={c.slug} />
                {c.label}
              </Link>
            ))}
            <div className="relative shrink-0">
              <button
                className="inline-flex items-center gap-1 px-2 py-2 text-sm text-muted"
                onClick={() => setMore((v) => !v)}
                aria-expanded={more}
              >
                More <ChevronDown className="size-4" />
              </button>
              {more ? (
                <div className="absolute right-0 z-50 mt-1 w-48 rounded-xl border border-line bg-surface p-1 shadow-lg">
                  <Link to="/portfolio" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                    Portfolio
                  </Link>
                  <Link to="/docs" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                    Docs
                  </Link>
                  <a href="/docs#fees" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                    Fees
                  </a>
                  <Link to="/c/$slug" params={{ slug: "commodities" }} className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                    Commodities
                  </Link>
                  <Link to="/c/$slug" params={{ slug: "climate" }} className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                    Climate
                  </Link>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <div className="border-t border-line px-4 md:hidden">
          <div className="relative py-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search markets"
              suppressHydrationWarning
              className="h-10 w-full rounded-xl border border-line bg-surface pr-4 pl-10 text-sm outline-none"
            />
          </div>
          {q && hits.length > 0 ? <Hits hits={hits} onPick={() => setQ("")} /> : null}
        </div>
        {nav ? (
          <div className="max-h-[70vh] space-y-1 overflow-y-auto border-t border-line px-4 py-3 md:hidden">
            <Link to="/" className="block rounded-xl px-3 py-3 text-sm font-semibold" onClick={() => setNav(false)}>
              Markets
            </Link>
            <Link to="/invest" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Perps · soon
            </Link>
            <Link to="/portfolio" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Portfolio
            </Link>
            <Link to="/docs" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Docs
            </Link>
            <Link to="/pro" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Pro
            </Link>
            <Link to="/combos" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Combos
            </Link>
            {CATEGORIES.map((c) => (
              <Link
                key={c.slug}
                to={c.slug === "trending" ? "/" : "/c/$slug"}
                params={c.slug === "trending" ? undefined : { slug: c.slug }}
                className="block rounded-xl px-3 py-3 text-sm text-muted"
                onClick={() => setNav(false)}
              >
                {c.label}
              </Link>
            ))}
          </div>
        ) : null}
      </header>
      <div className="border-b border-line bg-surface/60">
        <p className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs text-muted">
          {catalog.status === "unconfigured" ? (
            <span>
              Markets open soon. Follow{" "}
              <a className="underline" href="https://x.com/0xPolysium" target="_blank" rel="noreferrer">
                @0xPolysium
              </a>{" "}
              on X.
            </span>
          ) : catalog.status === "error" ? (
            <span>Couldn't load markets. Retry from the board.</span>
          ) : (
            <span>
              {activeChain.name} · chain {activeChain.id} · {COLLATERAL_SYMBOL} · HYPE gas
            </span>
          )}
        </p>
      </div>
      <main className="mx-auto min-w-0 max-w-7xl px-4 py-5">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-bg/95 px-1 py-2 backdrop-blur md:hidden">
        <Link to="/" className="grid place-items-center text-xs font-semibold text-muted">Markets</Link>
        <Link to="/portfolio" className="grid place-items-center text-xs font-semibold text-muted">Portfolio</Link>
        <Link to="/docs" className="grid place-items-center text-xs font-semibold text-muted">Docs</Link>
        <button className="text-xs font-semibold text-muted" onClick={() => setNav(true)}>More</button>
      </nav>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Mark className="mark-glow size-6" />
            <div>
              <p className="text-sm font-semibold">Polysium</p>
              <p className="text-xs text-muted">Outcome markets on Elysium. No leverage, no liquidations.</p>
            </div>
          </div>
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            <Link to="/portfolio" className="hover:text-fg">Portfolio</Link>
            <Link to="/docs" className="hover:text-fg">Docs</Link>
            <Link to="/terms" className="hover:text-fg">Risk</Link>
            <a className="hover:text-fg" href="/docs#fees">Fees</a>
            <a className="hover:text-fg" href={explorer} target="_blank" rel="noreferrer">
              Explorer
            </a>
            <a className="hover:text-fg" href="https://x.com/0xPolysium" target="_blank" rel="noreferrer">
              @0xPolysium
            </a>
          </nav>
        </div>
      </footer>
      {connectOpen ? <ConnectCard onClose={() => setConnectOpen(false)} /> : null}
    </div>
  );
}

function Hits({
  hits,
  onPick,
}: {
  hits: { id: string; title: string; category: string }[];
  onPick: () => void;
}) {
  return (
    <ul className="absolute top-12 z-50 max-h-80 w-full overflow-auto rounded-xl border border-line bg-surface">
      {hits.map((m) => (
        <li key={m.id}>
          <Link to="/market/$id" params={{ id: m.id }} onClick={onPick} className="block px-4 py-3 text-sm hover:bg-surface-2">
            <span className="text-faint">{categoryLabel(m.category)} · </span>
            {m.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function DisconnectRow({ onDone }: { onDone: () => void }) {
  const { disconnect } = useDisconnect();
  return (
    <button
      className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2"
      onClick={() => {
        disconnect();
        onDone();
      }}
    >
      Disconnect
    </button>
  );
}

function ConnectCard({ onClose }: { onClose: () => void }) {
  const connectors = useConnectors();
  const { connect, isPending, error } = useConnect();
  const { isConnected } = useAccount();
  const [ready, setReady] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (isConnected) onClose();
  }, [isConnected, onClose]);

  useEffect(() => {
    let cancel = false;
    void Promise.all(
      connectors.map(async (connector) => {
        try {
          return [connector.id, Boolean(await connector.getProvider())] as const;
        } catch {
          return [connector.id, false] as const;
        }
      }),
    ).then((rows) => {
      if (!cancel) setReady(Object.fromEntries(rows));
    });
    return () => {
      cancel = true;
    };
  }, [connectors]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-bg/70 p-4 sm:place-items-center" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-6"
        role="dialog"
        aria-labelledby="connect-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="connect-title" className="text-2xl font-semibold">
            Connect a wallet
          </h2>
          <button className="grid size-10 place-items-center rounded-full hover:bg-surface-2" onClick={onClose} aria-label="Close connect dialog">
            <X className="size-5" />
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">
          {activeChain.name} · chain {activeChain.id}. Gas is HYPE. Collateral is {COLLATERAL_SYMBOL}.
        </p>
        {demoMode ? (
          <button
            className="mt-5 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink"
            onClick={() => {
              useDemoBook.getState().enter();
              onClose();
            }}
          >
            Continue in demo
          </button>
        ) : null}
        <div className="mt-5 space-y-2">
          {namedWallets.map((wallet) => {
            const connector = connectors.find((item) => item.id === wallet.id);
            const installed = connector ? ready[connector.id] : false;
            if (connector && installed) {
              return (
                <button
                  key={wallet.id}
                  disabled={isPending}
                  onClick={() => connect({ connector })}
                  className="h-12 w-full rounded-lg border border-line text-sm font-semibold hover:bg-surface-2"
                >
                  {wallet.name}
                </button>
              );
            }
            return (
              <a
                key={wallet.id}
                href={wallet.install}
                target="_blank"
                rel="noreferrer"
                className="flex h-12 w-full items-center justify-center rounded-lg border border-line text-sm font-semibold text-muted hover:bg-surface-2"
              >
                {wallet.name} is not installed
              </a>
            );
          })}
        </div>
        {error ? <p className="mt-3 text-sm text-down">{error.message}</p> : null}
      </div>
    </div>
  );
}
