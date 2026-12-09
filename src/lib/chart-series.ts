/** A single price is an opening print, not a trade history. Draw it flat across the chart. */
export function padFlatSeries(data: number[]) {
  const clean = data.filter((value) => Number.isFinite(value));
  if (clean.length === 0) return { points: [] as number[], flat: true, empty: true };
  if (clean.length === 1) return { points: [clean[0], clean[0]], flat: true, empty: false };
  return { points: clean, flat: false, empty: false };
}
