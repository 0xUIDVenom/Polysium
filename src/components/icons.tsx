export function Crest({ name, id }: { name?: string; id?: string }) {
  const key = `${id ?? ""} ${name ?? ""}`.toLowerCase();
  if (key.includes("btc") || key.includes("bitcoin")) return <Coin />;
  if (key.includes("eth") || key.includes("ether")) return <Gem />;
  if (key.includes("nvda") || key.includes("chip") || key.includes("lumen") || key.includes("fusion")) return <Chip />;
  if (key.includes("fed") || key.includes("cpi") || key.includes("house") || key.includes("press")) return <Columns />;
  if (key.includes("munich") || key.includes("madrid") || key.includes("rook") || key.includes("prest")) return <Shield name={name ?? "S"} />;
  if (key.includes("harbor") || key.includes("france") || key.includes("janvier")) return <FlagFR />;
  if (key.includes("north") || key.includes("brazil") || key.includes("zan")) return <FlagBR />;
  if (key.includes("chicago") || key.includes("tampa")) return <Ball />;
  if (name) return <Shield name={name} />;
  return <Chip />;
}

function Coin() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="16" fill="#f7931a" />
      <path
        fill="#fff"
        d="M17.4 7.2h-2.1v2.1h-1.6V7.2H11.8v2.1H9.6v2h1.7c.9 0 1.3.3 1.3 1.1v.2c-1.6.3-2.6 1-2.6 2.4 0 1.6 1.2 2.6 3.1 2.8v2.3h1.9v-2.2h1.6v2.2h1.9v-2.3c2.2-.3 3.5-1.5 3.5-3.4 0-1.5-.9-2.5-2.4-2.9 1.1-.5 1.8-1.4 1.8-2.7 0-1.8-1.4-2.8-3.4-3zm-3.2 4.2h2.4c.9 0 1.5.4 1.5 1.2s-.6 1.3-1.5 1.3h-2.4V11.4zm0 4.4h2.7c1 0 1.7.5 1.7 1.4s-.7 1.4-1.7 1.4h-2.7v-2.8z"
      />
    </svg>
  );
}

function Chip() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#111" />
      <path d="M9 12h14v2h-5v6h5v2H9v-2h5v-6H9v-2z" fill="#fff" />
    </svg>
  );
}

function Gem() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#627eea" />
      <path d="M16 6l7 9-7 11-7-11 7-9zm0 3.2L11.6 15 16 22.4 20.4 15 16 9.2z" fill="#fff" />
    </svg>
  );
}

function Columns() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#1c2430" />
      <path d="M8 22V12h3v10H8zm6 0V8h3v14h-3zm6 0v-6h3v6h-3z" fill="#d6dde8" />
    </svg>
  );
}

function Ball() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="16" fill="#16351f" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#fff" strokeWidth="1.4" />
      <path d="M16 6v4M16 22v4M6 16h4M22 16h4M9 9l3 3M20 20l3 3M23 9l-3 3M12 20l-3 3" stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}

function FlagFR() {
  return (
    <span className="inline-flex size-8 shrink-0 overflow-hidden rounded-full" aria-hidden>
      <span className="h-full flex-1 bg-[#0055a4]" />
      <span className="h-full flex-1 bg-white" />
      <span className="h-full flex-1 bg-[#ef4135]" />
    </span>
  );
}

function FlagBR() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="16" fill="#009b3a" />
      <path d="M16 6l10 10-10 10L6 16 16 6z" fill="#ffdf00" />
      <circle cx="16" cy="16" r="4.2" fill="#002776" />
    </svg>
  );
}

function Shield({ name }: { name: string }) {
  const hues = ["#7a1f3d", "#1d4e89", "#0f6b4c", "#8a5a12", "#3d2a6d"];
  const fill = hues[name.charCodeAt(0) % hues.length];
  const letter = name.trim().slice(0, 1).toUpperCase();
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <circle cx="16" cy="16" r="16" fill={fill} />
      <path d="M16 6.5l7 2.2v6.4c0 4.6-2.8 8.4-7 9.9-4.2-1.5-7-5.3-7-9.9V8.7l7-2.2z" fill="#fff" fillOpacity="0.92" />
      <text x="16" y="19" textAnchor="middle" fontSize="9" fontWeight="700" fill={fill}>
        {letter}
      </text>
    </svg>
  );
}
