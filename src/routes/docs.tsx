import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import book from "@/config/addresses.mainnet.json";

const rpc = "https://rpc.elysium.kinetiq.xyz";
const sink = "0x4499aB4fec372f19B09a2a89a8535d2C2CD1dED0";

export const Route = createFileRoute("/docs")({
  head: () => ({
    meta: [
      { title: "Docs · Polysium" },
      { name: "description", content: "How Polysium prices, the vault, fees, and the 24 hour result window work." },
    ],
  }),
  component: DocsPage,
});

const sections = [
  ["how", "How it works"],
  ["fees", "Fees"],
  ["vault", "Vault"],
  ["sink", "Fee sink"],
  ["challenge", "24 hour window"],
  ["risks", "Risks"],
  ["addresses", "Addresses"],
  ["signers", "Signers"],
  ["faq", "FAQ"],
];

function DocsPage() {
  const [sinkCode, setSinkCode] = useState<"unknown" | "empty" | "present">("unknown");
  useEffect(() => {
    let cancel = false;
    void fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getCode", params: [sink, "latest"] }),
    })
      .then((response) => response.json())
      .then((body: { result?: string }) => {
        if (cancel) return;
        const code = body.result ?? "0x";
        setSinkCode(code === "0x" || code === "0x0" ? "empty" : "present");
      })
      .catch(() => {
        if (!cancel) setSinkCode("unknown");
      });
    return () => {
      cancel = true;
    };
  }, []);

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
            Outcome markets on Elysium. A share pays 1 USDC if that outcome wins and 0 if it does not. There is no leverage. Nothing on this page is a promise about future results.
          </p>

          <h2 id="how" className="mt-10 text-xl font-semibold text-fg">How it works</h2>
          <p className="mt-3">
            The price is a Hyperliquid HIP-4 mid, signed by the price feed. A fill has to land within 3 cents of that signed mid. The vault is the counterparty. Buying one Yes share locks 1 USDC. You pay the price. The vault pays the rest and holds the other side.
          </p>
          <p className="mt-3">
            The signed mid is clamped to 0.5¢–99.5¢. A quote older than 45 seconds, more than 5 seconds ahead of the chain, or older than the last quote that market accepted is rejected.
          </p>

          <h2 id="fees" className="mt-10 text-xl font-semibold text-fg">Fees</h2>
          <p className="mt-3">
            The trading fee is 2% of what you pay. 1% stays in the vault. 1% is the treasury share. Until a treasury address is set, that treasury share stays in the vault as well.
          </p>

          <h2 id="vault" className="mt-10 text-xl font-semibold text-fg">Vault</h2>
          <p className="mt-3">
            The vault can start empty. With no cash, the size cap is zero and a trade does not go through. Deposits mint shares. <code className="text-fg">fund()</code> adds USDC without minting shares. Each market's exposure is capped at a tenth of the vault's cash. Withdrawals use a conservative mark. A position with a stale price is marked at zero on the way out. An exit fee of 0.5% stays in the vault.
          </p>

          <h2 id="sink" className="mt-10 text-xl font-semibold text-fg">Fee sink</h2>
          <p className="mt-3">
            VaultFeeSink has no owner and no withdrawal. $POLYSIUM creator fees can be claimed into the sink. The only path out is USDC sent to <code className="text-fg">vault.fund()</code>, which mints no shares. Native HYPE is swapped on the Uniswap v3 0.05% WHYPE/USDC pool, at least at the 30-minute TWAP minus 1%, at most once every 15 minutes, for 0.1 to 5 HYPE.
          </p>

          <h2 id="challenge" className="mt-10 text-xl font-semibold text-fg">24 hour window</h2>
          <p className="mt-3">
            After a market's close, anyone can post a result signed by the same signer set. It sits for 24 hours. A newer signed result replaces it and restarts the clock. Then anyone can finalize. Winning shares redeem 1 USDC. There is no challenge bond in this version, so another valid signature can reset the clock.
          </p>

          <h2 id="risks" className="mt-10 text-xl font-semibold text-fg">Risks</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>The signers and the Hyperliquid API they read are trusted inside the 3 cent band and the 45 second window.</li>
            <li>A leaked signer key can move the mid inside that band. It cannot set a price outside the clamp.</li>
            <li>The sink's TWAP can be leaned on by trading the WHYPE pool. The 1% floor, the 15 minute gap, and the 5 HYPE cap bound that.</li>
            <li>Leaving during a stale price takes the zero mark. People who stay keep the inventory.</li>
            <li>The 24 hour result window can be reset until a bond exists.</li>
            <li>No outside review of these contracts is published. You can lose what you deposit.</li>
          </ul>
          <p className="mt-3">
            <Link to="/terms" className="text-glow">Risk disclosure</Link>
          </p>

          <h2 id="addresses" className="mt-10 text-xl font-semibold text-fg">Addresses</h2>
          <p className="mt-3">Chain {book.chainId}. The table is read from <code className="text-fg">src/config/addresses.mainnet.json</code>.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-faint">
                <tr><th className="py-2">Contract</th><th>Address</th><th>Status</th></tr>
              </thead>
              <tbody>
                {book.contracts.map((row) => {
                  const pending = row.address.toLowerCase() === sink.toLowerCase() ? sinkCode !== "present" : row.note === "pending deploy" || !row.address;
                  const status = row.address.toLowerCase() === sink.toLowerCase() && sinkCode === "present" ? "code on chain" : pending ? "pending deploy" : row.note;
                  return (
                    <tr key={row.name} className="border-t border-line">
                      <td className="py-2 text-fg">{row.name}</td>
                      <td className="py-2 font-mono text-xs">
                        {row.address && !pending ? (
                          <a className="text-glow" href={`${book.explorer}/address/${row.address}`} target="_blank" rel="noreferrer">{row.address}</a>
                        ) : row.address ? (
                          <span>{row.address}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2">{status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            Source: <a className="text-glow" href={book.github} target="_blank" rel="noreferrer">{book.github}</a>
          </p>

          <h2 id="signers" className="mt-10 text-xl font-semibold text-fg">Signers</h2>
          <p className="mt-3">
            {book.signers.threshold} of {book.signers.count} keys must sign a price or a result. Changing the set or the owner of the price feed waits {book.signers.timelockHours} hours. The owner generates the keys on the signer hosts. This page does not list private keys. Public addresses are added here after that generation.
          </p>
          {book.signers.addresses.length === 0 ? (
            <p className="mt-2">No signer addresses published yet.</p>
          ) : (
            <ul className="mt-2 font-mono text-xs">
              {book.signers.addresses.map((address) => (
                <li key={address}>{address}</li>
              ))}
            </ul>
          )}

          <h2 id="faq" className="mt-10 text-xl font-semibold text-fg">FAQ</h2>
          <Faq q="Where do prices come from?" a="From Hyperliquid HIP-4 books. Signers publish the mid. A trade has to be within 3 cents of that mid." />
          <Faq q="Can the vault be empty?" a="Yes. Trades do not fill until the vault holds cash. Creator fees can fund it without minting shares." />
          <Faq q="Who can take funds out of the sink?" a="Nobody. It has no owner and no withdrawal. USDC leaves only through vault.fund(), which does not mint shares." />
          <Faq q="How long does a result sit?" a="24 hours. A newer valid signature replaces it and the clock starts again." />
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
