import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEMO_CASH } from "@/lib/demo";

export type DemoPosition = {
  marketId: string;
  outcome: 0 | 1;
  shares: number;
  cost: number;
};

type DemoBook = {
  cash: number;
  entered: boolean;
  positions: DemoPosition[];
  enter: () => void;
  buy: (marketId: string, outcome: 0 | 1, pricePct: number, spend: number) => string | null;
  sell: (marketId: string, outcome: 0 | 1, pricePct: number, shares: number) => string | null;
};

function upsert(list: DemoPosition[], next: DemoPosition) {
  const rest = list.filter((row) => !(row.marketId === next.marketId && row.outcome === next.outcome));
  const prev = list.find((row) => row.marketId === next.marketId && row.outcome === next.outcome);
  const shares = (prev?.shares ?? 0) + next.shares;
  const cost = (prev?.cost ?? 0) + next.cost;
  if (shares <= 1e-9) return rest;
  return [...rest, { marketId: next.marketId, outcome: next.outcome, shares, cost: Math.max(0, cost) }];
}

export const useDemoBook = create<DemoBook>()(
  persist(
    (set, get) => ({
      cash: DEMO_CASH,
      entered: false,
      positions: [],
      enter: () => set({ entered: true }),
      buy: (marketId, outcome, pricePct, spend) => {
        if (!get().entered) return "Continue in demo first.";
        if (!(spend > 0)) return "Enter an amount.";
        if (spend > get().cash + 1e-9) return "Insufficient balance.";
        const px = pricePct / 100;
        if (!(px > 0 && px < 1)) return "No price for that outcome.";
        const shares = spend / px;
        set((state) => ({
          cash: state.cash - spend,
          positions: upsert(state.positions, { marketId, outcome, shares, cost: spend }),
        }));
        return null;
      },
      sell: (marketId, outcome, pricePct, shares) => {
        if (!get().entered) return "Continue in demo first.";
        const held = get().positions.find((row) => row.marketId === marketId && row.outcome === outcome);
        if (!held || shares > held.shares + 1e-9) return "Not enough shares.";
        const px = pricePct / 100;
        const proceeds = shares * px;
        const costOut = held.shares === 0 ? 0 : (held.cost * shares) / held.shares;
        set((state) => ({
          cash: state.cash + proceeds,
          positions: upsert(state.positions, { marketId, outcome, shares: -shares, cost: -costOut }),
        }));
        return null;
      },
    }),
    { name: "polysium-demo" },
  ),
);
