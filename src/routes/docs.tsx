import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import book from "@/config/addresses.mainnet.json";
import { showSourceLinks } from "@/lib/public-links";

export const Route = createFileRoute("/docs")({
  head: () => ({
    meta: [
      { title: "Docs · Polysium" },
      { name: "description", content: "How Polysium outcome markets work. The trading fee on this launch is 0." },
    ],
  }),
  component: DocsPage,
});

const sections = [
  ["how", "How it works"],
  ["fees", "Fees"],
  ["caps", "Caps"],
  ["resolution", "Resolution"],
  ["risks", "Risks"],
  ["addresses", "Addresses"],
  ["faq", "FAQ"],
];

function DocsPage() {
  return (
    <Shell>
      <div className="grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav className="hidden lg:block" aria-label="Docs">
          <ul className="sticky top-24 space-y-1 text-sm">
            {sections.map(([id, label]) => (
              <li key={id}>
                <a className="block rounded-lg px-2 py-1 text-muted hover:bg-surface hover:text-fg" href={`#${id}`}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="max-w-3xl text-sm leading-relaxed text-muted">
          <p className="text-xs font-semibold tracking-wide text-glow uppercase">Docs</p>
          <h1 className="mt-2 text-3xl font-semibold text-fg">Polysium</h1>
          <p className="mt-3">
            Outcome markets on Elysium. A winning share redeems 1 unit of the quote token. A losing share redeems 0. There is no leverage. This launch is the exchange only. It does not include a vault or a fee collector.
          </p>

          <h2 id="how" className="mt-10 text-xl font-semibold text-fg">How it works</h2>
          <p className="mt-3">
            Each market is a complete set. Splitting 1 quote token mints one share of every outcome. Merging a full set returns 1 quote token. The price of an outcome is its reserve weight: price_i = (1 / r_i) / sum(1 / r_j). Prices sit between 1% and 99% and sum to 1.
          </p>
          <p className="mt-3">
            You buy and sell shares against those reserves. A buy or a sell that would move any outcome outside 1¢–99¢ reverts. The smallest buy or split is 1 USDC. A near-zero outcome cannot be sold below 1¢ because of that bound, so holders redeem after settle. After the market's end time, buys and sells stop. Merge and redeem stay open. A pause stops new buys and splits. Sells, merges, and redeems stay open so a position can be closed.
          </p>

          <h2 id="fees" className="mt-10 text-xl font-semibold text-fg">Fees</h2>
          <p className="mt-3">The trading fee on this launch is 0. There is no function that changes it.</p>

          <h2 id="caps" className="mt-10 text-xl font-semibold text-fg">Caps</h2>
          <p className="mt-3">
            On mainnet the owner sets the seed, the per-market cap, the global cap, and the wallet cap in the environment before deploy. The script does not fill those in. They are limits, not a balance or a volume figure.
          </p>

          <h2 id="resolution" className="mt-10 text-xl font-semibold text-fg">Resolution</h2>
          <p className="mt-3">
            closeMarket only stops trading. The owner or the resolver can call it, and it sets the end time to now. It does not pick a winner. The resolver calls settle(id, winner) after the end time. That call is what resolves the market. There is no dispute module. A void, when the rules allow it, pays 1 divided by the number of outcomes. The fee on a void is 0.
          </p>

          <h2 id="risks" className="mt-10 text-xl font-semibold text-fg">Risks</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>No outside review of these contracts is published.</li>
            <li>A share can pay 0. You can lose what you deposit.</li>
            <li>The resolver is a team-controlled address until the owner moves it.</li>
            <li>The team can pause new buys. Caps limit size. They do not remove loss inside the cap.</li>
          </ul>
          <p className="mt-3">
            <Link to="/terms" className="text-glow">Risk disclosure</Link>
          </p>

          <h2 id="addresses" className="mt-10 text-xl font-semibold text-fg">Addresses</h2>
          <p className="mt-3">
            Chain {book.chainId}. An empty address means that contract is not deployed.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-faint">
                <tr><th className="py-2">Contract</th><th>Address</th><th>Status</th></tr>
              </thead>
              <tbody>
                {book.contracts.map((row) => {
                  const pending = !row.address || row.note === "pending deploy";
                  return (
                    <tr key={row.name} className="border-t border-line">
                      <td className="py-2 text-fg">{row.name}</td>
                      <td className="py-2 font-mono text-xs">
                        {row.address && !pending ? (
                          <a className="text-glow" href={`${book.explorer}/address/${row.address}`} target="_blank" rel="noreferrer">{row.address}</a>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2">{pending ? "pending deploy" : row.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {showSourceLinks ? (
            <p className="mt-3">
              Source: <a className="text-glow" href={book.github} target="_blank" rel="noreferrer">{book.github}</a>
            </p>
          ) : null}

          <h2 id="faq" className="mt-10 text-xl font-semibold text-fg">FAQ</h2>
          <Faq q="What is the fee?" a="0. There is no setter. Gas is HYPE and is not a Polysium fee." />
          <Faq q="Is there a vault or a fee collector?" a="No. This launch is the exchange. A vault and a collector are not deployed and are not part of trading." />
          <Faq q="When do markets show on the site?" a="When the exchange address is set and the markets exist onchain. Until then the home says Launching soon." />
          <Faq q="Who resolves a market?" a="The resolver calls settle(id, winner) after the end time. closeMarket only stops trading. It does not choose the winner." />
          <Faq q="Has an outside firm reviewed the contracts?" a="No review is published. Read the source and the risk disclosure before you deposit." />
        </article>
      </div>
    </Shell>
  );
}

function Faq({ q, a }: { q: string; a: string }) {
  return (
    <div className="mt-4">
      <h3 className="font-semibold text-fg">{q}</h3>
      <p className="mt-1">{a}</p>
    </div>
  );
}
