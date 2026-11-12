/**
 * Purchase line arithmetic in integer centimes (plan step 04).
 * HT = qty × unit price × (1 − discount); TVA on the discounted HT.
 */
export interface LineInput {
  qty: number;
  unitPriceHT: number;
  discountRate?: number | null;
  tvaRate?: number | null;
}

export interface LineTotals {
  htCents: number;
  discountCents: number;
  tvaCents: number;
  ttcCents: number;
}

const c = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);

export function lineTotals(l: LineInput): LineTotals {
  const gross = Math.round(l.qty * c(l.unitPriceHT));
  const discountCents = Math.round((gross * (Number(l.discountRate) || 0)) / 100);
  const htCents = gross - discountCents;
  const tvaCents = Math.round((htCents * (Number(l.tvaRate) || 0)) / 100);
  return { htCents, discountCents, tvaCents, ttcCents: htCents + tvaCents };
}

export function documentTotals(lines: LineInput[]) {
  const t = lines.map(lineTotals).reduce(
    (acc, x) => ({
      htCents: acc.htCents + x.htCents,
      discountCents: acc.discountCents + x.discountCents,
      tvaCents: acc.tvaCents + x.tvaCents,
      ttcCents: acc.ttcCents + x.ttcCents,
    }),
    { htCents: 0, discountCents: 0, tvaCents: 0, ttcCents: 0 },
  );
  return {
    totalHT: t.htCents / 100,
    totalTVA: t.tvaCents / 100,
    discountTotal: t.discountCents / 100,
    totalTTC: t.ttcCents / 100,
  };
}

/**
 * Effective unit cost of a received line: free units (UG) lower the cost of
 * every unit. cost = line HT / (paid + free units).
 */
export function effectiveUnitCost(l: LineInput & { qtyFree?: number | null }): number {
  const units = l.qty + (Number(l.qtyFree) || 0);
  if (units <= 0) return 0;
  return Math.round((lineTotals(l).htCents / units) * 100) / 10000;
}

/**
 * Suggested order quantity (plan step 04 §2):
 * max(reorderQty, maxStock − stock, avgDaily × coverDays − stock) − already on order.
 */
export function suggestedQuantity(p: {
  stock: number;
  minStock: number;
  maxStock: number | null;
  reorderQty: number | null;
  avgDaily: number;
  coverDays: number;
  onOrder: number;
}): number {
  const stock = Math.max(0, p.stock);
  const needsCover = p.avgDaily * p.coverDays > stock;
  if (stock > p.minStock && !needsCover) return 0;
  const target = Math.max(
    p.reorderQty ?? 0,
    (p.maxStock ?? 0) - stock,
    Math.ceil(p.avgDaily * p.coverDays) - stock,
    p.minStock + 1 - stock,
  );
  return Math.max(0, Math.ceil(target - p.onOrder));
}
