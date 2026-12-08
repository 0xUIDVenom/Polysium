import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown, Menu, Search, X } from "lucide-react";
import { useAccount, useConnect, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { CATEGORIES, categoryLabel } from "@/lib/markets";
import { useBook } from "@/lib/book";
import { elysiumTestnet, exchangeConfigured } from "@/lib/chains";
import { CatalogProvider, useCatalog } from "@/lib/catalog";
import { Mark } from "@/components/mark";
import { CategoryIcon } from "@/components/asset-icon";

function useDesk() {
  useEffect(() => {
    void useBook.persist.rehydrate();
    const id = window.setInterval(() => {
      if (useBook.getState().mode === "demo") useBook.getState().tick();
    }, 1700);
    return () => window.clearInterval(id);
  }, []);
}

const primaryLinks = [
  { to: "/" as const, label: "Trending" },
  { to: "/c/$slug" as const, slug: "live", label: "Live", badge: "Live" },
  { to: "/c/$slug" as const, slug: "sports", label: "Sports" },
];

export function Shell({ children }: { children: ReactNode }) {
  useDesk();
  return (
    <CatalogProvider>
      <Frame>{children}</Frame>
    </CatalogProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const mode = useBook((s) => s.mode);
  const setMode = useBook((s) => s.setMode);
  const signedIn = useBook((s) => s.signedIn);
  const name = useBook((s) => s.name);
  const cash = useBook((s) => s.cash);
  const openAuth = useBook((s) => s.openAuth);
  const authOpen = useBook((s) => s.authOpen);
  const catalog = useCatalog();
  const { address, isConnected, chainId } = useAccount();
  const [q, setQ] = useState("");
  const [nav, setNav] = useState(false);
  const [more, setMore] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const hits = useMemo(() => catalog.search(q), [catalog, q]);
  const onTestnet = chainId === elysiumTestnet.id;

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
            <div className="hidden rounded-lg border border-line p-0.5 text-xs font-semibold sm:flex" role="group" aria-label="Book">
              <button
                className={`h-8 rounded-md px-2 ${mode === "demo" ? "bg-fg text-bg" : "text-muted"}`}
                aria-pressed={mode === "demo"}
                onClick={() => setMode("demo")}
              >
                Demo
              </button>
              <button
                className={`h-8 rounded-md px-2 ${mode === "testnet" ? "bg-fg text-bg" : "text-muted"}`}
                aria-pressed={mode === "testnet"}
                onClick={() => setMode("testnet")}
              >
                Testnet
              </button>
            </div>
            {mode === "demo" ? (
              signedIn ? (
                <Link to="/portfolio" className="text-right">
                  <p className="text-xs text-faint">{name}</p>
                  <p className="text-sm font-semibold tabular-nums">${cash.toLocaleString("en-US", { maximumFractionDigits: 0 })}</p>
                </Link>
              ) : (
                <button
                  onClick={() => openAuth(true)}
                  className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink"
                >
                  Enter demo
                </button>
              )
            ) : isConnected && address ? (
              <Link to="/portfolio" className="text-right">
                <p className="text-xs text-faint">{onTestnet ? "Elysium testnet" : "Wrong network"}</p>
                <p className="text-sm font-semibold tabular-nums">
                  {address.slice(0, 6)}…{address.slice(-4)}
                </p>
              </Link>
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
                  <Link to="/pro" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                    Fees
                  </Link>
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
            <div className="mb-2 flex rounded-lg border border-line p-0.5 text-sm font-semibold" role="group" aria-label="Book">
              <button className={`h-10 flex-1 rounded-md ${mode === "demo" ? "bg-fg text-bg" : "text-muted"}`} onClick={() => setMode("demo")}>
                Demo
              </button>
              <button className={`h-10 flex-1 rounded-md ${mode === "testnet" ? "bg-fg text-bg" : "text-muted"}`} onClick={() => setMode("testnet")}>
                Testnet
              </button>
            </div>
            <Link to="/" className="block rounded-xl px-3 py-3 text-sm font-semibold" onClick={() => setNav(false)}>
              Predict
            </Link>
            <Link to="/invest" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Prices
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
          {mode === "demo" ? (
            <span>Demo book. Prices move in this browser. Nothing on this board is onchain.</span>
          ) : catalog.status === "unconfigured" ? (
            <span>Testnet mode. This deployment has no exchange address yet, so the chain board is empty. The demo book is one toggle away.</span>
          ) : catalog.status === "error" ? (
            <span>Could not read Elysium testnet. {catalog.error}</span>
          ) : (
            <span>
              Elysium testnet · chain 99801 · fully collateralized outcomes · pUSD quote · HYPE gas
              {exchangeConfigured ? "" : ""}
            </span>
          )}
        </p>
      </div>
      <main className="mx-auto min-w-0 max-w-7xl px-4 py-5">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-bg/95 px-1 py-2 backdrop-blur md:hidden">
        <Link to="/" className="grid place-items-center text-xs font-semibold text-muted">Markets</Link>
        <Link to="/invest" className="grid place-items-center text-xs font-semibold text-muted">Perps</Link>
        <Link to="/combos" className="grid place-items-center text-xs font-semibold text-muted">Combos</Link>
        <Link to="/pro" className="grid place-items-center text-xs font-semibold text-muted">Pro</Link>
        <Link to="/portfolio" className="grid place-items-center text-xs font-semibold text-muted">Book</Link>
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
            <Link to="/pro" className="hover:text-fg">Fees</Link>
            <a className="hover:text-fg" href="https://testnet.elysium.kinetiq.xyz/explorer" target="_blank" rel="noreferrer">
              Explorer
            </a>
            <a className="hover:text-fg" href="https://x.com/0xPolysium" target="_blank" rel="noreferrer">
              @0xPolysium
            </a>
          </nav>
        </div>
      </footer>
      {authOpen ? <DemoCard /> : null}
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

function DemoCard() {
  const openAuth = useBook((s) => s.openAuth);
  const signUp = useBook((s) => s.signUp);
  const signedIn = useBook((s) => s.signedIn);
  const signOut = useBook((s) => s.signOut);
  const name = useBook((s) => s.name);
  const [draft, setDraft] = useState(name);
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-bg/70 p-4 sm:place-items-center">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6" role="dialog" aria-labelledby="demo-title">
        <div className="flex items-start justify-between gap-4">
          <h2 id="demo-title" className="text-2xl font-semibold">{signedIn ? name : "Enter the demo book"}</h2>
          <button className="grid size-10 place-items-center rounded-full hover:bg-surface-2" onClick={() => openAuth(false)} aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">$10,000 of paper cash. Fills stay in this browser. Switch to Testnet to trade the contracts.</p>
        {signedIn ? (
          <button
            className="mt-6 h-12 w-full rounded-lg border border-line font-semibold"
            onClick={() => {
              signOut();
              openAuth(false);
            }}
          >
            Leave demo
          </button>
        ) : (
          <form
            className="mt-6 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              signUp(draft);
            }}
          >
            <label className="block text-sm text-muted" htmlFor="trader">
              Display name
            </label>
            <input
              id="trader"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Your name"
              className="h-12 w-full rounded-xl border border-line bg-bg px-4 outline-none focus:border-primary"
            />
            <button className="h-12 w-full rounded-lg bg-primary font-semibold text-primary-ink" type="submit">
              Enter demo
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function ConnectCard({ onClose }: { onClose: () => void }) {
  const connectors = useConnectors();
  const { connect, isPending, error } = useConnect();
  const { isConnected, chainId } = useAccount();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const seen = new Set<string>();
  const unique = connectors.filter((c) => {
    if (seen.has(c.name)) return false;
    seen.add(c.name);
    return true;
  });
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-bg/70 p-4 sm:place-items-center">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6" role="dialog" aria-labelledby="connect-title">
        <div className="flex items-start justify-between gap-4">
          <h2 id="connect-title" className="text-2xl font-semibold">Connect a wallet</h2>
          <button className="grid size-10 place-items-center rounded-full hover:bg-surface-2" onClick={onClose} aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">
          MetaMask, Rabby, or any injected wallet. Polysium trades on Elysium testnet. Gas is HYPE. Collateral is pUSD.
        </p>
        <div className="mt-5 space-y-2">
          {unique.map((connector) => (
            <button
              key={connector.uid}
              disabled={isPending}
              onClick={() => connect({ connector })}
              className="h-12 w-full rounded-lg border border-line text-sm font-semibold hover:bg-surface-2"
            >
              {connector.name}
            </button>
          ))}
          {unique.length === 0 ? <p className="text-sm text-muted">No injected wallet found in this browser.</p> : null}
        </div>
        {isConnected && chainId !== elysiumTestnet.id ? (
          <button
            className="mt-3 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-ink"
            disabled={switching}
            onClick={() => switchChain({ chainId: elysiumTestnet.id })}
          >
            Switch to Elysium testnet
          </button>
        ) : null}
        {isConnected ? (
          <button className="mt-3 h-12 w-full rounded-lg border border-line text-sm font-semibold" onClick={() => disconnect()}>
            Disconnect
          </button>
        ) : null}
        {error ? <p className="mt-3 text-sm text-down">{error.message}</p> : null}
      </div>
    </div>
  );
}
