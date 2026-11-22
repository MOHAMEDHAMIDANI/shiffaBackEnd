/** Physical inventory rules (plan step 14). */

export type UncountedPolicy = 'KEEP' | 'ZERO';

/**
 * Variance of a counted line. With ALLOW_SALES_WITH_DELTA, stock that moved
 * after the snapshot (sales: negative) is part of what should be on the shelf.
 */
export function lineVariance(expectedQty: number, movementsSinceSnapshot: number, countedQty: number | null, uncounted: UncountedPolicy = 'KEEP'): number {
  if (countedQty === null || countedQty === undefined) return uncounted === 'ZERO' ? -(expectedQty + movementsSinceSnapshot) : 0;
  return countedQty - (expectedQty + movementsSinceSnapshot);
}

/** A gap of at least `threshold` units must be counted again before validation. */
export function needsRecount(variance: number, threshold: number): boolean {
  return threshold > 0 && Math.abs(variance) >= threshold;
}

export function lineValue(qty: number, unitCost: number): number {
  return Math.round(qty * Math.round((Number(unitCost) || 0) * 100)) / 100;
}

/** Note history when a line is counted several times (the last value wins). */
export function appendCountHistory(note: string | null, previous: number | null, next: number, who: string, at = new Date()): string | null {
  if (previous === null || previous === undefined || previous === next) return note;
  const stamp = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const entry = `${stamp} ${who}: ${previous} → ${next}`;
  return (note ? `${note} | ${entry}` : entry).slice(-500);
}
