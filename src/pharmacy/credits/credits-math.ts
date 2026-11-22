/** Customer credit rules (plan step 13), in integer centimes. */

export type LimitCheck = { ok: true } | { ok: false; reason: 'OVER_LIMIT'; available: number };

/** A credit sale must keep the balance within the limit (an audited override can bypass it). */
export function checkCreditLimit(balanceCents: number, amountCents: number, limitCents: number): LimitCheck {
  if (balanceCents + amountCents <= limitCents) return { ok: true };
  return { ok: false, reason: 'OVER_LIMIT', available: Math.max(0, limitCents - balanceCents) / 100 };
}

export interface DebitItem {
  id: string;
  amountCents: number;
  date: Date | string;
}

/**
 * Unpaid sales view: payments and credits are applied to the oldest debts
 * first (FIFO). Returns what is still outstanding on each debit, oldest first.
 */
export function allocateFifo(debits: DebitItem[], paidCents: number): Array<DebitItem & { outstandingCents: number }> {
  let left = Math.max(0, paidCents);
  return [...debits]
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .map((d) => {
      const used = Math.min(left, d.amountCents);
      left -= used;
      return { ...d, outstandingCents: d.amountCents - used };
    });
}

export type CreditAging = '0_30' | '30_60' | '60_90' | '90_plus';

/** Aging of an unpaid debit by days since the sale. */
export function creditAging(date: Date | string, now = new Date()): CreditAging {
  const days = Math.floor((now.getTime() - new Date(date).getTime()) / 86_400_000);
  if (days < 30) return '0_30';
  if (days < 60) return '30_60';
  if (days < 90) return '60_90';
  return '90_plus';
}
