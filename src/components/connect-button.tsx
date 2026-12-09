import { Wallet } from "lucide-react";

export function ConnectButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[linear-gradient(180deg,#9aa6ff_0%,#6e7cf5_100%)] px-3.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8b9cff] sm:px-4"
    >
      <Wallet className="size-4" aria-hidden />
      Connect
    </button>
  );
}
