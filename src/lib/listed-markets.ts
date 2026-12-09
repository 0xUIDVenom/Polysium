/** A market is on the public board only when the exchange actually has it. */

export function isListedSummary(summary: { question?: string; outcomeCount?: number }): boolean {
  return Boolean(summary.question?.trim()) && (summary.outcomeCount ?? 0) > 0;
}

export function liveDeploymentRows<T extends { onchainId: number }>(rows: readonly T[], marketCount: number): T[] {
  if (!Number.isInteger(marketCount) || marketCount <= 0) return [];
  return rows.filter((row) => Number.isInteger(row.onchainId) && row.onchainId >= 0 && row.onchainId < marketCount);
}
