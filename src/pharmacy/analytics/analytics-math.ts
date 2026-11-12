/** Analytics helpers (plan step 16). Pure, unit-tested. */

export interface Period {
  /** inclusive, YYYY-MM-DD */
  from: string;
  /** inclusive, YYYY-MM-DD */
  to: string;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};

/** Requested period, defaulting to the current month up to today. */
export function resolvePeriod(from?: string, to?: string, now = new Date()): Period {
  const f = from ?? iso(new Date(now.getFullYear(), now.getMonth(), 1));
  const t = to ?? iso(now);
  return f <= t ? { from: f, to: t } : { from: t, to: f };
}

/** The period of equal length just before (for "vs previous period"). */
export function previousPeriod(p: Period): Period {
  const from = parse(p.from);
  const to = parse(p.to);
  const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  const prevTo = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1);
  const prevFrom = new Date(prevTo.getFullYear(), prevTo.getMonth(), prevTo.getDate() - days + 1);
  return { from: iso(prevFrom), to: iso(prevTo) };
}

/** Change in %, one decimal; null when there is nothing to compare with. */
export function deltaPct(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export type AbcClass = 'A' | 'B' | 'C';

/** ABC: products sorted by revenue; A = first 80 % of revenue, B = next 15 %, C = the rest. */
export function abcClassify<T extends { revenue: number }>(rows: T[]): Array<T & { abc: AbcClass; cumulativePct: number }> {
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  const total = sorted.reduce((s, r) => s + Math.max(0, r.revenue), 0);
  let running = 0;
  return sorted.map((r) => {
    const before = total ? (running / total) * 100 : 100;
    running += Math.max(0, r.revenue);
    const abc: AbcClass = before < 80 ? 'A' : before < 95 ? 'B' : 'C';
    return { ...r, abc, cumulativePct: total ? Math.round((running / total) * 1000) / 10 : 0 };
  });
}

export function round2(n: number | string | null | undefined): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}
