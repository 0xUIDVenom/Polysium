export function SoonBanner({ product }: { product: string }) {
  return (
    <div className="mb-6 rounded-2xl border border-[#8B9CFF]/50 bg-[#8B9CFF]/10 px-4 py-3">
      <p className="text-sm font-semibold text-[#c5ceff]">Coming soon</p>
      <p className="mt-1 text-sm text-muted">
        {product} stays on the screen so you can see the shape of it. It is not tradable, and it is not onchain.
      </p>
    </div>
  );
}
