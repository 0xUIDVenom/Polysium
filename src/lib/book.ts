import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { getMarket, markets, type Market, type Outcome } from "@/lib/markets";

export type BookSide = "yes" | "no" | "long" | "short";

export type Position = {
  key: string;
  marketId: string;
  outcomeId: string;
  side: BookSide;
  qty: number;
  cost: number;
};

export type Fill = {
  id: string;
  label: string;
  side: BookSide;
  qty: number;
  price: number;
  cost: number;
  at: number;
};

type BookState = {
  signedIn: boolean;
  name: string;
  cash: number;
  positions: Position[];
  fills: Fill[];
  yieldOn: boolean;
  authOpen: boolean;
  mode: "demo" | "testnet";
  saved: string[];
  quotes: Record<string, number>;
  openAuth: (open: boolean) => void;
  setMode: (mode: "demo" | "testnet") => void;
  toggleSaved: (id: string) => void;
  signUp: (name: string) => void;
  signOut: () => void;
  toggleYield: () => void;
  tick: () => void;
  quoteOutcome: (o: Outcome) => number;
  quotePerp: (m: Market) => number;
  buyEvent: (marketId: string, outcomeId: string, side: "yes" | "no", spend: number) => string | null;
  tradePerp: (marketId: string, side: "long" | "short", spend: number) => string | null;
  closePosition: (key: string) => string | null;
  portfolioValue: () => number;
};

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

function nudge(price: number, toward: number) {
  const step = (Math.random() - 0.48) * 1.4 + (toward - price) * 0.02;
  return clamp(Math.round((price + step) * 10) / 10, 1, 99);
}

export const useBook = create<BookState>()(
  persist(
    (set, get) => ({
      signedIn: false,
      name: "",
      cash: 10000,
      positions: [],
      fills: [],
      yieldOn: false,
      authOpen: false,
      mode: "testnet",
      saved: [],
      quotes: {},
      openAuth: (authOpen) => set({ authOpen }),
      setMode: (mode) => set({ mode }),
      toggleSaved: (id) =>
        set((s) => ({
          saved: s.saved.includes(id) ? s.saved.filter((x) => x !== id) : [...s.saved, id],
        })),
      signUp: (name) =>
        set({
          signedIn: true,
          name: name.trim() || "Trader",
          authOpen: false,
        }),
      signOut: () => set({ signedIn: false, authOpen: false }),
      toggleYield: () => set((s) => ({ yieldOn: !s.yieldOn })),
      tick: () => {
        const quotes = { ...get().quotes };
        for (const m of markets) {
          if (m.kind === "perp" && m.perp) {
            const key = `perp:${m.id}`;
            const cur = quotes[key] ?? m.perp.price;
            const step = cur * (Math.random() - 0.5) * 0.004;
            quotes[key] = Math.round((cur + step) * 100) / 100;
          }
          for (const o of m.outcomes) {
            quotes[o.id] = nudge(quotes[o.id] ?? o.price, o.price);
          }
        }
        set({ quotes });
      },
      quoteOutcome: (o) => get().quotes[o.id] ?? o.price,
      quotePerp: (m) => get().quotes[`perp:${m.id}`] ?? m.perp?.price ?? 0,
      buyEvent: (marketId, outcomeId, side, spend) => {
        const m = getMarket(marketId);
        const o = m?.outcomes.find((x) => x.id === outcomeId);
        if (!m || !o) return "Market unavailable";
        if (!get().signedIn) {
          set({ authOpen: true });
          return "Sign up to trade";
        }
        if (spend < 1) return "Minimum is $1";
        if (spend > get().cash + 1e-6) return "Not enough cash";
        const px = get().quoteOutcome(o);
        const unit = side === "yes" ? px : 100 - px;
        if (unit <= 0.5) return "No offer at this price";
        const qty = spend / (unit / 100);
        const key = `${marketId}:${outcomeId}:${side}`;
        set((s) => {
          const existing = s.positions.find((p) => p.key === key);
          const positions = existing
            ? s.positions.map((p) =>
                p.key === key ? { ...p, qty: p.qty + qty, cost: p.cost + spend } : p,
              )
            : [...s.positions, { key, marketId, outcomeId, side, qty, cost: spend }];
          const fill: Fill = {
            id: `${Date.now()}`,
            label: `${m.title} · ${o.name}`,
            side,
            qty,
            price: unit,
            cost: spend,
            at: Date.now(),
          };
          return {
            cash: s.cash - spend,
            positions,
            fills: [fill, ...s.fills].slice(0, 16),
          };
        });
        return null;
      },
      tradePerp: (marketId, side, spend) => {
        const m = getMarket(marketId);
        if (!m?.perp) return "Market unavailable";
        if (!get().signedIn) {
          set({ authOpen: true });
          return "Sign up to trade";
        }
        if (spend < 1) return "Minimum is $1";
        if (spend > get().cash + 1e-6) return "Not enough cash";
        const px = get().quotePerp(m);
        const qty = spend / px;
        const key = `${marketId}:perp:${side}`;
        set((s) => {
          const existing = s.positions.find((p) => p.key === key);
          const positions = existing
            ? s.positions.map((p) =>
                p.key === key ? { ...p, qty: p.qty + qty, cost: p.cost + spend } : p,
              )
            : [
                ...s.positions,
                { key, marketId, outcomeId: "perp", side, qty, cost: spend },
              ];
          return {
            cash: s.cash - spend,
            positions,
            fills: [
              {
                id: `${Date.now()}`,
                label: `${m.perp!.symbol} ${side}`,
                side,
                qty,
                price: px,
                cost: spend,
                at: Date.now(),
              },
              ...s.fills,
            ].slice(0, 16),
          };
        });
        return null;
      },
      closePosition: (key) => {
        const pos = get().positions.find((p) => p.key === key);
        if (!pos) return "Position already closed";
        const m = getMarket(pos.marketId);
        if (!m) return "Market unavailable";
        let value = 0;
        if (pos.side === "yes" || pos.side === "no") {
          const o = m.outcomes.find((x) => x.id === pos.outcomeId);
          if (!o) return "Contract unavailable";
          const px = get().quoteOutcome(o);
          const unit = pos.side === "yes" ? px : 100 - px;
          value = pos.qty * (unit / 100);
        } else if (m.perp) {
          const px = get().quotePerp(m);
          const entry = pos.cost / pos.qty;
          value =
            pos.side === "long"
              ? pos.qty * px
              : pos.cost + (entry - px) * pos.qty;
          value = Math.max(0, value);
        }
        set((s) => ({
          cash: s.cash + value,
          positions: s.positions.filter((p) => p.key !== key),
          fills: [
            {
              id: `${Date.now()}`,
              label: `Close ${pos.key}`,
              side: pos.side,
              qty: pos.qty,
              price: value,
              cost: -value,
              at: Date.now(),
            },
            ...s.fills,
          ].slice(0, 16),
        }));
        return null;
      },
      portfolioValue: () => {
        const s = get();
        let v = s.cash;
        for (const pos of s.positions) {
          const m = getMarket(pos.marketId);
          if (!m) continue;
          if (pos.side === "yes" || pos.side === "no") {
            const o = m.outcomes.find((x) => x.id === pos.outcomeId);
            if (!o) continue;
            const px = s.quoteOutcome(o);
            const unit = pos.side === "yes" ? px : 100 - px;
            v += pos.qty * (unit / 100);
          } else if (m.perp) {
            const px = s.quotePerp(m);
            const entry = pos.cost / pos.qty;
            const mv =
              pos.side === "long" ? pos.qty * px : pos.cost + (entry - px) * pos.qty;
            v += Math.max(0, mv);
          }
        }
        if (s.yieldOn) v += s.cash * 0.0002;
        return v;
      },
    }),
    {
      name: "polysium-book",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (s) => ({
        signedIn: s.signedIn,
        name: s.name,
        cash: s.cash,
        positions: s.positions,
        fills: s.fills,
        yieldOn: s.yieldOn,
        mode: s.mode,
        saved: s.saved,
      }),
    },
  ),
);

export function markValue(pos: Position, quotesReady = true) {
  const m = getMarket(pos.marketId);
  if (!m || !quotesReady) return pos.cost;
  const book = useBook.getState();
  if (pos.side === "yes" || pos.side === "no") {
    const o = m.outcomes.find((x) => x.id === pos.outcomeId);
    if (!o) return 0;
    const px = book.quoteOutcome(o);
    const unit = pos.side === "yes" ? px : 100 - px;
    return pos.qty * (unit / 100);
  }
  if (!m.perp) return 0;
  const px = book.quotePerp(m);
  const entry = pos.cost / pos.qty;
  const mv = pos.side === "long" ? pos.qty * px : pos.cost + (entry - px) * pos.qty;
  return Math.max(0, mv);
}
