/**
 * Chifa / CNAS tiers-payant split (plan step 12 §2), in integer centimes.
 *
 *   reimbursementBase = (tarifReference ?? ppa ?? unitPrice) + (shpReimbursed ? shp : 0)   per unit
 *   rate              = 100 for a chronic-disease line of a chronic patient, else the insurance rate,
 *                       capped by the product's own rate when it has one
 *   payer             = qty × min(unitPrice, base) × rate / 100   (never more than the line total)
 *   patient           = line total − payer                         (non-covered % + price above the reference)
 *
 * Rates and rules must be confirmed with a practising pharmacist and the
 * current CNAS agreement; they are kept configurable.
 */

export interface ChifaPolicy {
  /** Insurance rate: 80 or 100 */
  defaultRate: number;
  /** Patient has a chronic disease (ALD) */
  isChronic: boolean;
  /** Pharmacy setting: the SHP (honoraire) is covered by the agreement */
  shpReimbursed: boolean;
}

export interface ChifaLineInput {
  qty: number;
  unitPrice: number;
  /** Line total after discount, in centimes */
  lineTotalCents: number;
  /** product.isChifa */
  isReimbursable: boolean;
  tarifReference: number | null;
  ppa: number | null;
  shp: number | null;
  /** product.reimbursementRate (cap), when set */
  productRate: number | null;
  /** The line treats the chronic condition (defaults to the patient's chronic status) */
  chronic?: boolean;
}

export interface ChifaLineSplit {
  payerCents: number;
  patientCents: number;
  /** Per-unit reimbursement base, centimes */
  baseCents: number;
  rate: number;
}

const c = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);

export function chifaRate(policy: ChifaPolicy, productRate: number | null, chronicLine: boolean): number {
  let rate = policy.isChronic && chronicLine ? 100 : Number(policy.defaultRate) || 0;
  if (productRate !== null && productRate !== undefined && Number(productRate) > 0) rate = Math.min(rate, Number(productRate));
  return Math.max(0, Math.min(100, rate));
}

export function chifaLineSplit(line: ChifaLineInput, policy: ChifaPolicy): ChifaLineSplit {
  const total = Math.max(0, line.lineTotalCents);
  if (!line.isReimbursable || line.qty <= 0) return { payerCents: 0, patientCents: total, baseCents: 0, rate: 0 };
  const reference = line.tarifReference ?? line.ppa ?? line.unitPrice;
  const baseCents = c(reference) + (policy.shpReimbursed ? c(line.shp) : 0);
  const rate = chifaRate(policy, line.productRate, line.chronic ?? policy.isChronic);
  const unitCovered = Math.min(c(line.unitPrice), baseCents);
  const payerCents = Math.min(total, Math.round((line.qty * unitCovered * rate) / 100));
  return { payerCents, patientCents: total - payerCents, baseCents, rate };
}

export function chifaTotals(splits: ChifaLineSplit[]) {
  const payer = splits.reduce((s, x) => s + x.payerCents, 0);
  const patient = splits.reduce((s, x) => s + x.patientCents, 0);
  return { payerTotal: payer / 100, patientTotal: patient / 100 };
}

export type AgingBucket = '0_30' | '30_60' | '60_90' | '90_plus';

/** Receivable aging by days since the sale. */
export function agingBucket(saleDate: Date | string, now = new Date()): AgingBucket {
  const days = Math.floor((now.getTime() - new Date(saleDate).getTime()) / 86_400_000);
  if (days < 30) return '0_30';
  if (days < 60) return '30_60';
  if (days < 90) return '60_90';
  return '90_plus';
}

/** Claim status from its lines (after a payment was recorded). */
export function claimStatusFromLines(lines: Array<{ status: string; amountClaimed: number; amountPaid: number }>): 'PAID' | 'PARTIALLY_PAID' | 'REJECTED' | 'SUBMITTED' {
  const open = lines.filter((l) => l.status === 'PENDING').length;
  if (open === lines.length) return 'SUBMITTED';
  const rejected = lines.filter((l) => ['REJECTED', 'RECLAIMED', 'WRITTEN_OFF'].includes(l.status)).length;
  if (rejected === lines.length) return 'REJECTED';
  const fullyPaid = !open && !rejected && lines.every((l) => c(l.amountPaid) >= c(l.amountClaimed));
  return fullyPaid ? 'PAID' : 'PARTIALLY_PAID';
}
