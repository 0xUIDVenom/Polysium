import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";

export const Route = createFileRoute("/docs")({
  head: () => ({
    meta: [
      { title: "Docs · Polysium" },
      { name: "description", content: "How Polysium outcome markets work on Elysium." },
    ],
  }),
  component: DocsPage,
});

function DocsPage() {
  return (
    <Shell>
      <article className="mx-auto max-w-2xl">
        <p className="text-xs font-semibold tracking-wide text-[#c5ceff] uppercase">Docs</p>
        <h1 className="mt-2 text-3xl font-semibold">How it works</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Polysium is a prediction market on Elysium. A share pays 1 collateral unit if the outcome happens and 0 if it does not. There is no leverage. Contracts are unaudited. Deposits are capped.
        </p>
        <h2 id="fees" className="mt-8 text-lg font-semibold">Fees</h2>
        <p className="mt-2 text-sm text-muted">The launch fee is 0. Opening a position is free. A void pays 0.5 per share on a binary market and does not charge a fee.</p>
        <h2 className="mt-8 text-lg font-semibold">Caps</h2>
        <p className="mt-2 text-sm text-muted">Default proposal: 5,000 collateral per market, 50,000 global, 1,000 per wallet per market. The admin can change these onchain.</p>
        <h2 className="mt-8 text-lg font-semibold">Resolution</h2>
        <p className="mt-2 text-sm text-muted">
          An admin wallet or Safe sets the result against the public source stored on the market. There is no dispute module. The deployer of the testnet exchange is the resolver until that address is pointed at a Safe.
        </p>
        <h2 className="mt-8 text-lg font-semibold">Test collateral</h2>
        <p className="mt-2 text-sm text-muted">
          Testnet collateral is pUSD, minted by the exchange owner or by calling drip() on the quote token (1,000 pUSD, once per hour). Gas is test HYPE from the Kinetiq faucet.
        </p>
        <Link to="/terms" className="mt-8 inline-block text-sm font-semibold text-primary">
          Risk disclosure
        </Link>
      </article>
    </Shell>
  );
}
