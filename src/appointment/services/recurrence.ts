/**
 * Occurrence dates of a recurring appointment series (pure, no I/O).
 *
 *  DAILY   every `interval` days
 *  WEEKLY  every `interval` weeks on `daysOfWeek` (0 = Sunday; default: the
 *          start date's weekday) — several weekdays per week are supported
 *  MONTHLY every `interval` months on `dayOfMonth` (default: the start day);
 *          months without that day (e.g. 31) are skipped, not shifted
 *
 * The series stops at whichever comes first: `count` occurrences, `until`,
 * or the safety limits (`maxCount`, `horizonDays` after the start).
 */
export interface RecurrenceRule {
  frequency?: string | null;
  interval?: number | null;
  daysOfWeek?: number[] | null;
  dayOfMonth?: number | null;
}

export interface RecurrenceLimits {
  count?: number | null;
  until?: Date | string | null;
  /** Hard caps so a series can never generate unbounded rows. */
  maxCount?: number;
  horizonDays?: number;
}

const DAY_MS = 86400000;

export function dateOnly(value: Date | string): Date {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function formatDateOnly(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Start of the week (Sunday) of a date, for "every N weeks" counting. */
function weekStart(d: Date): Date {
  const w = dateOnly(d);
  w.setDate(w.getDate() - w.getDay());
  return w;
}

export function occurrenceDates(start: Date | string, rule: RecurrenceRule, limits: RecurrenceLimits = {}): Date[] {
  const first = dateOnly(start);
  const interval = Math.max(1, Math.floor(Number(rule.interval) || 1));
  const maxCount = Math.min(limits.maxCount ?? 104, limits.count && limits.count > 0 ? limits.count : Infinity);
  const horizon = new Date(first.getTime() + (limits.horizonDays ?? 366) * DAY_MS);
  const until = limits.until ? dateOnly(limits.until) : null;
  const last = until && until < horizon ? until : horizon;
  const freq = String(rule.frequency || 'WEEKLY').toUpperCase();
  const out: Date[] = [];
  const push = (d: Date) => { if (d >= first && d <= last && out.length < maxCount) out.push(new Date(d)); };

  if (freq === 'DAILY') {
    for (let d = new Date(first); d <= last && out.length < maxCount; d.setDate(d.getDate() + interval)) push(d);
    return out;
  }

  if (freq === 'MONTHLY') {
    const dom = Math.min(31, Math.max(1, Number(rule.dayOfMonth) || first.getDate()));
    for (let i = 0; out.length < maxCount; i += interval) {
      const y = first.getFullYear(), m = first.getMonth() + i;
      const d = new Date(y, m, dom);
      if (d > last) break;
      if (d.getDate() === dom) push(d); // month too short → skipped
      if (i > 12 * 50) break;
    }
    return out;
  }

  // WEEKLY (default)
  const days = (rule.daysOfWeek?.length ? rule.daysOfWeek : [first.getDay()])
    .map(Number)
    .filter((n) => n >= 0 && n <= 6);
  const allowed = new Set(days.length ? days : [first.getDay()]);
  const w0 = weekStart(first).getTime();
  for (let d = new Date(first); d <= last && out.length < maxCount; d.setDate(d.getDate() + 1)) {
    const weeks = Math.round((weekStart(d).getTime() - w0) / (7 * DAY_MS));
    if (weeks % interval === 0 && allowed.has(d.getDay())) push(d);
  }
  return out;
}

/** Next occurrence strictly after `after` (cron top-up). */
export function nextOccurrenceAfter(
  start: Date | string,
  after: Date | string,
  rule: RecurrenceRule,
  limits: RecurrenceLimits = {},
): Date | null {
  const a = dateOnly(after);
  const all = occurrenceDates(start, rule, { ...limits, maxCount: limits.maxCount ?? 400 });
  return all.find((d) => d > a) ?? null;
}
