import { usePrivy } from "@privy-io/react-auth";
import { useAccount, useDisconnect } from "wagmi";
import { Link } from "@tanstack/react-router";
import { ConnectButton } from "@/components/connect-button";
import { useDepositDialog } from "@/lib/deposit";
export function solanaAddress(user: { linkedAccounts: { type: string; address?: string; chainType?: string }[] } | null) {
  const row = user?.linkedAccounts.find((account) => account.type === "wallet" && account.chainType === "solana");
  return row?.address ?? "";
}

export function PrivyAccount({
  open,
  setOpen,
  explorer,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  explorer: string;
}) {
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { address } = useAccount();
  const { disconnect } = useDisconnect();
  const setDepositOpen = useDepositDialog((s) => s.setOpen);
  const solana = solanaAddress(user);

  if (!ready) {
    return <span className="h-10 w-24 rounded-full bg-surface" />;
  }

  if (!authenticated) {
    return (
      <ConnectButton onClick={() => login()} />
    );
  }

  const shown = address ?? "";
  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="inline-flex h-10 items-center rounded-full border border-line px-3 text-sm font-semibold tabular-nums"
      >
        {shown ? `${shown.slice(0, 6)}…${shown.slice(-4)}` : "Account"}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-64 rounded-xl border border-line bg-surface p-2 text-sm">
          <p className="px-3 py-2 text-xs text-muted">Trades use the Elysium wallet. Solana is login only.</p>
          {shown ? (
            <p className="px-3 py-1 text-xs text-faint tabular-nums">Elysium {shown.slice(0, 6)}…{shown.slice(-4)}</p>
          ) : null}
          {solana ? (
            <p className="px-3 py-1 text-xs text-faint break-all">Solana {solana.slice(0, 4)}…{solana.slice(-4)}</p>
          ) : (
            <p className="px-3 py-1 text-xs text-faint">No Solana wallet linked</p>
          )}
          {shown ? (
            <a className="block rounded-lg px-3 py-2 hover:bg-surface-2" href={`${explorer}/address/${shown}`} target="_blank" rel="noreferrer">
              View on explorer
            </a>
          ) : null}
          <button
            type="button"
            className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2"
            onClick={() => {
              setOpen(false);
              setDepositOpen(true);
            }}
          >
            Deposit
          </button>
          <Link to="/portfolio" className="block rounded-lg px-3 py-2 hover:bg-surface-2" onClick={() => setOpen(false)}>
            Portfolio
          </Link>
          <button
            className="block w-full rounded-lg px-3 py-2 text-left hover:bg-surface-2"
            onClick={() => {
              disconnect();
              void logout();
              setOpen(false);
            }}
          >
            Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}
