import { createFileRoute, Link } from "@tanstack/react-router";
import { Shell } from "@/components/shell";

export const Route = createFileRoute("/pro")({ component: ProPage });

const rows = [
  ["Standard", "$0", "Paper fills at the touch", "Included"],
  ["Pro", "$0", "Same book, labeled for the desk", "Included"],
  ["API", "—", "No live wire in this demo", "Not offered"],
];

function ProPage() {
  return (
    <Shell>
      <p className="text-xs font-semibold tracking-wide text-primary uppercase">Pro</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">A desk view of the same paper book.</h1>
      <p className="mt-3 max-w-xl text-muted">
        Fees are zero because nothing settles outside the browser. The ladder below is the product, not a price list.
      </p>
      <div className="mt-8 overflow-hidden rounded-3xl border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface text-faint">
            <tr>
              <th className="px-4 py-3 font-medium">Tier</th>
              <th className="px-4 py-3 font-medium">Fee</th>
              <th className="px-4 py-3 font-medium">Fills</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]} className="border-t border-line">
                {r.map((cell) => (
                  <td key={cell} className="px-4 py-4">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Link to="/portfolio" className="mt-6 inline-flex h-11 items-center rounded-full bg-primary px-5 font-semibold text-primary-ink">
        Open the book
      </Link>
    </Shell>
  );
}
