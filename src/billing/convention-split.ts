/**
 * Part of an amount paid by a convention (CNAS, CASNOS, company…): a percentage of the price,
 * capped per exam / request when the convention has a cap. One rule for radiology and lab.
 */
export function conventionShare(amount: number, coveragePct: number, cap: number | null | undefined): number {
  if (!(amount > 0) || !(coveragePct > 0)) return 0;
  let covered = (amount * coveragePct) / 100;
  if (cap !== null && cap !== undefined) covered = Math.min(covered, Number(cap));
  return Math.round(covered * 100) / 100;
}
