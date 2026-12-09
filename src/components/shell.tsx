import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown, CircleHelp, Lock, Menu, Search, X } from "lucide-react";
import { formatUnits } from "viem";
import { erc20Abi } from "viem";
import { useAccount, useConnect, useConnectors, useDisconnect, useReadContract, useSwitchChain } from "wagmi";
import { CATEGORIES, categoryLabel } from "@/lib/markets";
import { activeChain, COLLATERAL_SYMBOL, quoteAddress } from "@/lib/chains";
import { CatalogProvider, useCatalog } from "@/lib/catalog";
import { useConnectDialog } from "@/lib/connect";
import { namedWallets } from "@/lib/wagmi";
import { Mark } from "@/components/mark";
import { PrivyAccount } from "@/components/privy-account";
import { ConnectButton } from "@/components/connect-button";
import { DepositDialog } from "@/components/deposit-dialog";
import { useDepositDialog } from "@/lib/deposit";
import { GitHubIcon, XIcon } from "@/components/brand-icons";
import { GITHUB_URL } from "@/lib/public-links";
import { LaunchMarks } from "@/components/launch-status";
import { captureReferral } from "@/lib/social/referral";
import { privyEnabled } from "@/lib/privy";
import { CategoryIcon } from "@/components/asset-icon";
import { TierBar } from "@/components/tier-bar";
import { tierForSlug } from "@/config/tiers";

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
  const setDepositOpen = useDepositDialog((s) => s.setOpen);
  const [q, setQ] = useState("");
  const [nav, setNav] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const hits = useMemo(() => catalog.search(q), [catalog, q]);
  const navCategories = useMemo(() => {
    const hidden = new Set(["trending", "live", "mentions", "climate", "commodities"]);
    const listed = CATEGORIES.filter((c) => !hidden.has(c.slug));
    const seen = new Set(CATEGORIES.map((c) => c.slug));
    const extra = [...new Set(catalog.markets.map((market) => market.category))]
      .filter((slug) => slug && !seen.has(slug) && !hidden.has(slug))
      .map((slug) => ({ slug, label: categoryLabel(slug) }));
    return [...listed, ...extra];
  }, [catalog.markets]);
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  useEffect(() => {
    captureReferral(searchStr);
  }, [searchStr]);
  const wrongNetwork = isConnected && chainId !== activeChain.id;
  const explorer = activeChain.blockExplorers.default.url;
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  function focusSearch() {
    const mobile = window.matchMedia("(max-width: 767px)").matches;
    if (!mobile) {
      searchRef.current?.focus();
      return;
    }
    setSearchOpen(true);
    window.setTimeout(() => mobileSearchRef.current?.focus(), 0);
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (event.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
        event.preventDefault();
        focusSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="min-h-screen bg-bg text-fg pb-16 md:pb-0">
      <header className="contents md:sticky md:top-0 md:z-40 md:block md:border-b md:border-line md:bg-bg/95 md:backdrop-blur">
        <div className="border-b border-line">
          <div className="no-scrollbar mx-auto flex min-w-0 max-w-7xl items-center overflow-x-auto px-4 py-1.5 md:overflow-hidden">
            <LaunchMarks token />
          </div>
        </div>
        <div className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur md:static md:z-auto md:border-b-0 md:bg-transparent md:backdrop-blur-none">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-3">
          <button
            className="grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-fg md:hidden"
            onClick={() => setNav((v) => !v)}
            aria-label={nav ? "Close menu" : "Open menu"}
          >
            {nav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <Mark className="mark-glow size-7" title="Polysium" />
            <span className="hidden font-semibold sm:inline">Polysium</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            <Link to="/" className={`px-2 py-2 text-sm font-semibold ${path === "/" ? "nav-underline" : "text-muted"}`}>Predict</Link>
            <Link to="/docs" className={`px-2 py-2 text-sm font-semibold ${path === "/docs" ? "nav-underline" : "text-muted"}`}>Docs</Link>
            <Link to="/invest" className="px-2 py-2 text-sm font-semibold text-muted">Perps</Link>
            <Link to="/feed" className={`px-2 py-2 text-sm font-semibold ${path === "/feed" ? "nav-underline" : "text-muted"}`}>Feed</Link>
            <Link to="/leaderboard" className={`px-2 py-2 text-sm font-semibold ${path === "/leaderboard" ? "nav-underline" : "text-muted"}`}>Leaderboard</Link>
          </nav>
          <div className="relative mx-auto hidden min-w-0 max-w-xl flex-1 md:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search Polysium..."
              suppressHydrationWarning
              className="h-10 w-full rounded-full border border-line bg-surface pr-10 pl-10 text-sm outline-none placeholder:text-faint focus:border-primary"
            />
            <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-faint">/</kbd>
            {q && hits.length > 0 ? <Hits hits={hits} onPick={() => setQ("")} /> : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            <CollateralBalance />
            <button
              type="button"
              onClick={() => setDepositOpen(true)}
              className="inline-flex h-10 items-center rounded-full border border-line px-3 text-sm font-semibold"
            >
              Deposit
            </button>
            {wrongNetwork ? (
              <button
                onClick={() => switchChain({ chainId: activeChain.id })}
                className="inline-flex h-10 items-center rounded-full bg-down px-4 text-sm font-semibold text-white"
              >
                Wrong network
              </button>
            ) : privyEnabled ? (
              <PrivyAccount open={accountOpen} setOpen={setAccountOpen} explorer={explorer} />
            ) : isConnected && address ? (
              <div className="relative">
                <button
                  onClick={() => setAccountOpen((v) => !v)}
                  className="inline-flex h-10 items-center rounded-full border border-line px-3 text-sm font-semibold tabular-nums"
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
                    <button
                      type="button"
                      className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2"
                      onClick={() => {
                        setAccountOpen(false);
                        setDepositOpen(true);
                      }}
                    >
                      Deposit
                    </button>
                    <Link to="/portfolio" className="block rounded-lg px-3 py-2 hover:bg-surface-2" onClick={() => setAccountOpen(false)}>
                      Portfolio
                    </Link>
                    <Link to="/leaderboard" className="block rounded-lg px-3 py-2 hover:bg-surface-2" onClick={() => setAccountOpen(false)}>
                      Leaderboard
                    </Link>
                    <DisconnectRow onDone={() => setAccountOpen(false)} />
                  </div>
                ) : null}
              </div>
            ) : (
              <ConnectButton onClick={() => setConnectOpen(true)} />
            )}
            <a
              href="https://x.com/0x_Polysium"
              target="_blank"
              rel="noreferrer"
              aria-label="Polysium on X"
              className="grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-fg"
            >
              <XIcon className="size-4" />
            </a>
            <Link
              to="/docs"
              aria-label="Help"
              className="grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-fg"
            >
              <CircleHelp className="size-4" />
            </Link>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub"
              className="grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-fg"
            >
              <GitHubIcon className="size-4" />
            </a>
          </div>
        </div>
        {nav ? (
          <div className="max-h-[70vh] space-y-1 overflow-y-auto border-t border-line px-4 py-3 md:hidden">
            <button
              type="button"
              className="block w-full rounded-xl px-3 py-3 text-left text-sm font-semibold"
              onClick={() => {
                setNav(false);
                setDepositOpen(true);
              }}
            >
              Deposit
            </button>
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
        </div>
        <div className="no-scrollbar mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4">
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-full text-muted md:hidden"
            aria-label={searchOpen ? "Close search" : "Search markets"}
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen((open) => !open)}
          >
            {searchOpen ? <X className="size-4" /> : <Search className="size-4" />}
          </button>
          <div className="flex w-max items-center gap-1 pr-6">
            <Link to="/" className={`shrink-0 px-2 py-2 text-sm ${path === "/" ? "nav-underline font-semibold" : "text-muted"}`}>Trending</Link>
            <Link to="/combos" className="shrink-0 px-2 py-2 text-sm text-muted">Combos</Link>
            <Link to="/c/$slug" params={{ slug: "live" }} className="shrink-0 px-2 py-2 text-sm text-muted">Breaking</Link>
            <Link to="/c/$slug" params={{ slug: "trending" }} className="shrink-0 px-2 py-2 text-sm text-muted">New</Link>
            <span className="mx-2 h-4 w-px shrink-0 bg-line" />
            <Link to="/c/$slug" params={{ slug: "hype" }} className={`inline-flex min-h-11 shrink-0 items-center px-2 text-sm ${path === "/c/hype" ? "font-semibold text-fg" : "text-muted"}`}>HYPE</Link>
            {navCategories.map((c) => {
              const tier = tierForSlug(c.slug);
              const locked = tier ? !tier.live : true;
              return (
                <Link
                  key={c.slug}
                  to="/c/$slug"
                  params={{ slug: c.slug }}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 px-2 text-sm whitespace-nowrap ${
                    locked ? "text-faint" : path === `/c/${c.slug}` ? "font-semibold text-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  {locked ? <Lock className="size-3.5" aria-hidden /> : <CategoryIcon slug={c.slug} />}
                  {c.label}
                  {tier && !tier.live ? <span className="rounded-full border border-line px-1.5 py-0.5 text-[10px]">Tier {tier.id}</span> : null}
                  {!tier ? <span className="rounded-full border border-line px-1.5 py-0.5 text-[10px]">Later</span> : null}
                </Link>
              );
            })}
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
        {searchOpen ? (
          <div className="px-4 pb-2 md:hidden">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
              <input
                ref={mobileSearchRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search markets"
                suppressHydrationWarning
                className="h-10 w-full scroll-mt-16 rounded-xl border border-line bg-surface pr-4 pl-10 text-sm outline-none"
              />
            </div>
            {q && hits.length > 0 ? <Hits hits={hits} onPick={() => setQ("")} /> : null}
          </div>
        ) : null}
        <TierBar />
      </header>
      <main className="mx-auto min-w-0 max-w-7xl px-4 py-4 pb-20">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid h-14 grid-cols-5 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Mobile">
        <Link to="/" className="grid place-items-center text-xs font-semibold text-muted">Home</Link>
        <button className="text-xs font-semibold text-muted" onClick={() => focusSearch()}>Search</button>
        <Link to="/feed" className="grid place-items-center text-xs font-semibold text-muted">Feed</Link>
        <Link to="/leaderboard" className="grid place-items-center text-xs font-semibold text-muted">Board</Link>
        <Link to="/portfolio" className="grid place-items-center text-xs font-semibold text-muted">Profile</Link>
      </nav>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Mark className="mark-glow mt-0.5 size-6" />
            <div>
              <p className="text-sm font-semibold">Polysium</p>
              <p className="mt-1 text-sm leading-relaxed text-fg">
                Trade the outcome. Settle in USDC. Prediction markets on Elysium.
              </p>
              <p className="mt-1 text-xs text-muted">No leverage, no liquidations.</p>
            </div>
          </div>
          <nav className="flex w-full shrink-0 flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted sm:w-auto" aria-label="Footer">
            <Link to="/portfolio" className="hover:text-fg">Portfolio</Link>
            <Link to="/docs" className="hover:text-fg">Docs</Link>
            <Link to="/terms" className="hover:text-fg">Risk</Link>
            <a className="hover:text-fg" href="/docs#fees">Fees</a>
            <a className="hover:text-fg" href={explorer} target="_blank" rel="noreferrer">
              Explorer
            </a>
            <span className="mx-1 hidden h-4 w-px bg-line sm:inline-block" aria-hidden />
            <span className="ml-auto inline-flex items-center gap-1 sm:ml-0">
              <a
                href="https://x.com/0x_Polysium"
                target="_blank"
                rel="noreferrer"
                aria-label="Polysium on X"
                className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-fg"
              >
                <XIcon className="size-4" />
              </a>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub"
                className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-fg"
              >
                <GitHubIcon className="size-4" />
              </a>
            </span>
          </nav>
        </div>
      </footer>
      {connectOpen ? <ConnectCard onClose={() => setConnectOpen(false)} /> : null}
      <DepositDialog />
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

function CollateralBalance() {
  const { address, isConnected } = useAccount();
  const balance = useReadContract({
    address: quoteAddress || undefined,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(isConnected && address && quoteAddress) },
  });
  if (!isConnected || !quoteAddress || balance.data == null) return null;
  const amount = Number(formatUnits(balance.data, 6));
  return (
    <span className="hidden tabular-nums text-xs text-muted sm:inline">
      {amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {COLLATERAL_SYMBOL}
    </span>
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
