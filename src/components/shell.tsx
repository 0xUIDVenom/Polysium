import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown, Menu, Search, X } from "lucide-react";
import { CATEGORIES, categoryLabel, compactUsd, searchMarkets } from "@/lib/markets";
import { useBook } from "@/lib/book";

function useDesk() {
  useEffect(() => {
    void useBook.persist.rehydrate();
    const id = window.setInterval(() => useBook.getState().tick(), 1700);
    return () => window.clearInterval(id);
  }, []);
}

const predictLinks = [
  { to: "/" as const, label: "Tendances" },
  { to: "/c/$slug" as const, slug: "sports", label: "Combos" },
  { to: "/c/$slug" as const, slug: "politics", label: "Dernières nouvelles" },
  { to: "/c/$slug" as const, slug: "tech", label: "Nouveau", badge: "Nouveau" },
];

export function Shell({ children }: { children: ReactNode }) {
  useDesk();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const signedIn = useBook((s) => s.signedIn);
  const name = useBook((s) => s.name);
  const cash = useBook((s) => s.cash);
  const openAuth = useBook((s) => s.openAuth);
  const authOpen = useBook((s) => s.authOpen);
  const [q, setQ] = useState("");
  const [nav, setNav] = useState(false);
  const [more, setMore] = useState(false);
  const hits = useMemo(() => searchMarkets(q), [q]);
  const perps = path.startsWith("/invest");
  const predict = !perps;

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-40 border-b border-line bg-bg">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
          <button
            className="grid size-10 place-items-center rounded-full md:hidden"
            onClick={() => setNav((v) => !v)}
            aria-label="Menu"
          >
            {nav ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <span className="grid size-7 place-items-center rounded-md bg-fg text-sm font-bold text-bg">P</span>
            <span className="hidden sm:inline">Pacta</span>
          </Link>
          <nav className="ml-2 hidden items-center gap-1 md:flex">
            <Link to="/" className={`px-2 py-2 text-sm font-semibold ${predict ? "text-fg" : "text-muted"}`}>
              Predict
            </Link>
            <Link to="/invest" className={`px-2 py-2 text-sm font-semibold ${perps ? "text-fg" : "text-muted"}`}>
              Perps
            </Link>
          </nav>
          <div className="relative ml-auto hidden min-w-0 flex-1 md:block md:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Rechercher des marchés…"
              suppressHydrationWarning
              className="h-10 w-full rounded-xl border border-line bg-surface pr-4 pl-10 text-sm outline-none placeholder:text-faint focus:border-primary"
            />
            {q && hits.length > 0 ? <Hits hits={hits} onPick={() => setQ("")} /> : null}
          </div>
          <div className="ml-auto flex items-center gap-2 md:ml-3">
            {signedIn ? (
              <Link to="/portfolio" className="text-right">
                <p className="text-xs text-faint">{name}</p>
                <p className="text-sm font-semibold tabular-nums">{compactUsd(cash)}</p>
              </Link>
            ) : (
              <>
                <button
                  onClick={() => openAuth(true)}
                  className="hidden h-10 rounded-lg border border-line px-4 text-sm font-semibold sm:inline"
                >
                  Se connecter
                </button>
                <button
                  onClick={() => openAuth(true)}
                  className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-ink"
                >
                  S'inscrire
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mx-auto hidden max-w-7xl items-center gap-1 px-4 pb-2 md:flex">
          {perps ? (
            <PerpNav />
          ) : (
            <>
              {predictLinks.map((l) =>
                l.to === "/" ? (
                  <Link key={l.label} to="/" className="px-2 py-2 text-sm font-medium text-fg">
                    {l.label}
                  </Link>
                ) : (
                  <Link
                    key={l.label}
                    to="/c/$slug"
                    params={{ slug: l.slug! }}
                    className="inline-flex items-center gap-1 px-2 py-2 text-sm text-muted hover:text-fg"
                  >
                    {l.label}
                    {l.badge ? (
                      <span className="rounded-md bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-ink">
                        {l.badge}
                      </span>
                    ) : null}
                  </Link>
                ),
              )}
              <span className="mx-2 h-4 w-px bg-line" />
              {CATEGORIES.filter((c) => !["trending", "live", "mentions", "climate", "commodities"].includes(c.slug)).map(
                (c) => (
                  <Link
                    key={c.slug}
                    to="/c/$slug"
                    params={{ slug: c.slug }}
                    className={`px-2 py-2 text-sm whitespace-nowrap ${
                      path === `/c/${c.slug}` ? "font-semibold text-fg" : "text-muted hover:text-fg"
                    }`}
                  >
                    {c.label}
                  </Link>
                ),
              )}
              <div className="relative">
                <button
                  className="inline-flex items-center gap-1 px-2 py-2 text-sm text-muted"
                  onClick={() => setMore((v) => !v)}
                >
                  Plus <ChevronDown className="size-4" />
                </button>
                {more ? (
                  <div className="absolute right-0 z-50 mt-1 w-48 rounded-xl border border-line bg-surface p-1">
                    <Link to="/portfolio" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                      Portefeuille
                    </Link>
                    <Link to="/cover" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                      Couverture
                    </Link>
                    <Link to="/pro" className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                      Frais
                    </Link>
                    <Link to="/c/$slug" params={{ slug: "live" }} className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2" onClick={() => setMore(false)}>
                      En direct
                    </Link>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
        <div className="border-t border-line px-4 md:hidden">
          <div className="relative py-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Rechercher des marchés…"
              suppressHydrationWarning
              className="h-10 w-full rounded-xl border border-line bg-surface pr-4 pl-10 text-sm outline-none"
            />
          </div>
          {q && hits.length > 0 ? <Hits hits={hits} onPick={() => setQ("")} /> : null}
        </div>
        {nav ? (
          <div className="space-y-1 border-t border-line px-4 py-3 md:hidden">
            <Link to="/" className="block rounded-xl px-3 py-3 text-sm font-semibold" onClick={() => setNav(false)}>
              Predict
            </Link>
            <Link to="/invest" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Perps
            </Link>
            <Link to="/portfolio" className="block rounded-xl px-3 py-3 text-sm" onClick={() => setNav(false)}>
              Portefeuille
            </Link>
            {CATEGORIES.slice(0, 8).map((c) => (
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
      <main className="mx-auto min-w-0 max-w-7xl overflow-x-clip px-4 py-5">{children}</main>
      {authOpen ? <AuthCard /> : null}
    </div>
  );
}

function PerpNav() {
  const items = ["Découvrir", "Classement", "Compétitions", "Tous les actifs", "Actions", "Crypto", "Indices"];
  return (
    <div className="no-scrollbar flex gap-1 overflow-x-auto">
      {items.map((label, i) => (
        <Link
          key={label}
          to="/invest"
          className={`shrink-0 px-2 py-2 text-sm whitespace-nowrap ${i === 0 ? "font-semibold text-fg" : "text-muted"}`}
        >
          {label}
          {label === "Compétitions" ? (
            <span className="ml-1 rounded-md bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-ink">Nouveau</span>
          ) : null}
        </Link>
      ))}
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
    <ul className="absolute top-12 z-50 w-full overflow-hidden rounded-xl border border-line bg-surface">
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

function AuthCard() {
  const openAuth = useBook((s) => s.openAuth);
  const signUp = useBook((s) => s.signUp);
  const signedIn = useBook((s) => s.signedIn);
  const signOut = useBook((s) => s.signOut);
  const name = useBook((s) => s.name);
  const [draft, setDraft] = useState(name);
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-bg/70 p-4 sm:place-items-center">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-2xl font-semibold">{signedIn ? name : "Créer un compte papier"}</h2>
          <button className="grid size-10 place-items-center rounded-full hover:bg-surface-2" onClick={() => openAuth(false)} aria-label="Fermer">
            <X className="size-5" />
          </button>
        </div>
        <p className="mt-2 text-sm text-muted">10 000 $ de cash démo. Rien ici ne déplace d'argent réel.</p>
        {signedIn ? (
          <button
            className="mt-6 h-12 w-full rounded-lg border border-line font-semibold"
            onClick={() => {
              signOut();
              openAuth(false);
            }}
          >
            Se déconnecter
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
              Nom affiché
            </label>
            <input
              id="trader"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Votre nom"
              className="h-12 w-full rounded-xl border border-line bg-bg px-4 outline-none focus:border-primary"
            />
            <button className="h-12 w-full rounded-lg bg-primary font-semibold text-primary-ink" type="submit">
              S'inscrire
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
