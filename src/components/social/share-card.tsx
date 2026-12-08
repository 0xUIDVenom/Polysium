import { useEffect, useRef, useState } from "react";
import type { Call } from "@/lib/social/types";
import { callReturn, formatPct } from "@/lib/social/score";
import { handleOf } from "@/components/social/ui";

export function ShareCardModal({ call, onClose }: { call: Call; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [variant, setVariant] = useState<"Call" | "Win" | "Fumble">(call.status === "won" ? "Win" : call.status === "lost" ? "Fumble" : "Call");
  const handle = handleOf(call.author);
  const url = `${window.location.origin}/call/${call.id}?ref=${handle}`;

  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const ctx = node.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#0C0E13";
    ctx.fillRect(0, 0, 1200, 630);
    const glow = ctx.createRadialGradient(200, 120, 20, 200, 120, 280);
    glow.addColorStop(0, "rgba(76, 97, 255, 0.35)");
    glow.addColorStop(1, "rgba(76, 97, 255, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1200, 630);
    ctx.fillStyle = "#8B9CFF";
    ctx.font = "600 28px sans-serif";
    ctx.fillText("Polysium", 64, 80);
    ctx.fillStyle = "#f4f5f8";
    ctx.font = "600 42px sans-serif";
    ctx.fillText(variant, 64, 180);
    ctx.font = "500 32px sans-serif";
    ctx.fillText(`${call.side.toUpperCase()} ${(call.entryPrice * 100).toFixed(0)}¢`, 64, 250);
    const pnl = call.status === "lost" ? "−100%" : formatPct(callReturn(call.entryPrice, call.status === "won" ? 1 : call.entryPrice, call.status));
    ctx.font = "700 72px sans-serif";
    ctx.fillStyle = call.status === "lost" ? "#e23b4a" : "#1f9d55";
    ctx.fillText(pnl, 64, 360);
    ctx.fillStyle = "#9aa3af";
    ctx.font = "500 24px sans-serif";
    ctx.fillText(`@${handle}`, 64, 440);
    ctx.fillText("Not financial advice.", 64, 540);
  }, [call, handle, variant]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-bg/70 p-4" onClick={onClose}>
      <div className="w-full max-w-xl rounded-2xl border border-line bg-surface p-4" onClick={(event) => event.stopPropagation()}>
        <canvas ref={canvas} width={1200} height={630} className="h-auto w-full rounded-xl" />
        <div className="mt-3 flex gap-2 text-sm">
          {(["Call", "Win", "Fumble"] as const).map((item) => (
            <button key={item} className={`rounded-lg px-3 py-1 ${variant === item ? "bg-primary text-primary-ink" : "border border-line"}`} onClick={() => setVariant(item)}>{item}</button>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className="h-10 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-ink"
            onClick={() => {
              const text = `${call.side.toUpperCase()} at ${(call.entryPrice * 100).toFixed(0)}¢ on Polysium`;
              window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, "_blank", "noopener");
            }}
          >
            Post on X
          </button>
          <button
            className="h-10 rounded-lg border border-line px-3 text-sm"
            onClick={() => {
              const link = canvas.current?.toDataURL("image/png");
              if (!link) return;
              const a = document.createElement("a");
              a.href = link;
              a.download = `polysium-${call.id}.png`;
              a.click();
            }}
          >
            Download PNG
          </button>
          <button className="h-10 rounded-lg border border-line px-3 text-sm" onClick={() => void navigator.clipboard.writeText(url)}>Copy link</button>
        </div>
      </div>
    </div>
  );
}
