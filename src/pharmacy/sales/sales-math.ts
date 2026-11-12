/**
 * Counter-sale arithmetic in integer centimes (plan step 06).
 * Prices are TTC (tax included); VAT is extracted from the line total.
 */
export interface SaleLineInput {
  qty: number;
  unitPrice: number;
  discountRate?: number | null;
  tvaRate?: number | null;
}

export interface SaleLineTotals {
  grossCents: number;
  discountCents: number;
  totalCents: number;
  tvaCents: number;
}

const c = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);

export function saleLine(l: SaleLineInput): SaleLineTotals {
  const grossCents = Math.round(l.qty * c(l.unitPrice));
  const discountCents = Math.round((grossCents * (Number(l.discountRate) || 0)) / 100);
  const totalCents = grossCents - discountCents;
  const rate = Number(l.tvaRate) || 0;
  const tvaCents = rate > 0 ? Math.round((totalCents * rate) / (100 + rate)) : 0;
  return { grossCents, discountCents, totalCents, tvaCents };
}

export function saleTotals(lines: SaleLineInput[]) {
  const sum = lines.map(saleLine).reduce(
    (a, x) => ({
      grossCents: a.grossCents + x.grossCents,
      discountCents: a.discountCents + x.discountCents,
      totalCents: a.totalCents + x.totalCents,
      tvaCents: a.tvaCents + x.tvaCents,
    }),
    { grossCents: 0, discountCents: 0, totalCents: 0, tvaCents: 0 },
  );
  return {
    subtotal: sum.grossCents / 100,
    discountTotal: sum.discountCents / 100,
    tvaTotal: sum.tvaCents / 100,
    total: sum.totalCents / 100,
  };
}

/**
 * Splits `totalCents` across allocations proportionally to their quantities,
 * putting the rounding remainder on the last one (so the parts always add up).
 */
export function splitByQty(totalCents: number, qtys: number[]): number[] {
  const all = qtys.reduce((s, q) => s + q, 0);
  if (all <= 0) return qtys.map(() => 0);
  let used = 0;
  return qtys.map((q, i) => {
    if (i === qtys.length - 1) return totalCents - used;
    const part = Math.round((totalCents * q) / all);
    used += part;
    return part;
  });
}

export interface PaymentInput {
  method: string;
  amount: number;
  tendered?: number | null;
}

/**
 * Validates payments against the amount due. Cash can be over-tendered
 * (change is given back); every other method must be exact.
 */
export function checkPayments(dueCents: number, payments: PaymentInput[]): { ok: true; changeCents: number } | { ok: false; reason: string } {
  if (!payments.length) return dueCents === 0 ? { ok: true, changeCents: 0 } : { ok: false, reason: 'NO_PAYMENT' };
  let paid = 0;
  let change = 0;
  for (const p of payments) {
    const amount = c(p.amount);
    if (amount <= 0) return { ok: false, reason: 'INVALID_AMOUNT' };
    paid += amount;
    if (p.method === 'CASH' && p.tendered !== null && p.tendered !== undefined) {
      const tendered = c(p.tendered);
      if (tendered < amount) return { ok: false, reason: 'TENDERED_TOO_LOW' };
      change += tendered - amount;
    }
  }
  if (paid !== dueCents) return { ok: false, reason: paid < dueCents ? 'UNDERPAID' : 'OVERPAID' };
  return { ok: true, changeCents: change };
}
