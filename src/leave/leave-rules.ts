/**
 * Leave rules shared by doctors and staff: how many days a leave takes, and what
 * a member has earned under the facility's policy. Pure functions (no database):
 * the services apply them to their ledgers.
 */
import { leave_type } from 'src/common/enum/all.enum';

export type AccrualMode = 'MONTHLY' | 'YEARLY';

/** What the facility decides (see LeavePolicyEntity). */
export interface LeavePolicyRules {
  /** Days earned per year of work (Algerian law: 30, i.e. 2.5 a month). */
  annualDays: number;
  accrual: AccrualMode;
  /** Earned days beyond this are not added (manual grants are refused). */
  maxBalance: number;
  /** Leave types that use the balance; the others (sick leave…) never do. */
  consumingTypes: string[];
  /** How far below zero a request may go (days granted in advance). */
  advanceDays: number;
}

export const DEFAULT_LEAVE_POLICY: LeavePolicyRules = {
  annualDays: 30,
  accrual: 'MONTHLY',
  maxBalance: 45,
  consumingTypes: [leave_type.VACATION, leave_type.PERSONAL, leave_type.EMERGENCY],
  advanceDays: 0,
};

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Local calendar day of a date (dates of leaves are day-precise). */
function dayNumber(d: Date | string): number {
  const x = typeof d === 'string' ? new Date(d) : d;
  return Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86400000);
}

/** Days a leave takes: calendar days, first and last included. */
export function leaveDays(start: Date | string, end: Date | string): number {
  return Math.max(0, dayNumber(end) - dayNumber(start) + 1);
}

export function consumesBalance(policy: Pick<LeavePolicyRules, 'consumingTypes'>, type: string | null | undefined): boolean {
  return !!type && policy.consumingTypes.includes(type);
}

/** Days added each month (monthly) or each year (yearly). */
export function accrualAmount(policy: Pick<LeavePolicyRules, 'annualDays' | 'accrual'>): number {
  return policy.accrual === 'YEARLY' ? round2(policy.annualDays) : round2(policy.annualDays / 12);
}

/** `date` + n months (or years), the day clamped to the month's length (31 Jan + 1 month = 28/29 Feb). */
function addPeriods(date: Date, n: number, unit: 'month' | 'year'): Date {
  const y = date.getFullYear() + (unit === 'year' ? n : 0);
  const m = date.getMonth() + (unit === 'month' ? n : 0);
  const first = new Date(y, m, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(date.getDate(), last));
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export interface AccrualDue {
  /** Unique per account and period: ACCRUAL:M:2026-03 / ACCRUAL:Y:2026-03-14. */
  key: string;
  /** The day it was earned. */
  date: Date;
  /** Days to add before the cap (the cap depends on the balance at that time). */
  amount: number;
}

/**
 * What the member has earned and not yet received, oldest first. The first
 * period is earned on the day they join (so a newcomer can take leave at once),
 * then one more on each monthly (or yearly) anniversary of that day.
 *
 * @param from  earn nothing before this day (members whose balance predates the
 *              facility's policy keep their old balance and earn from then on)
 * @param done  keys already in the ledger
 */
export function dueAccruals(
  policy: Pick<LeavePolicyRules, 'annualDays' | 'accrual'>,
  joinDate: Date,
  asOf: Date,
  opts: { from?: Date | null; done?: Set<string> } = {},
): AccrualDue[] {
  const out: AccrualDue[] = [];
  const amount = accrualAmount(policy);
  if (!(amount > 0) || Number.isNaN(joinDate?.getTime?.())) return out;
  const unit = policy.accrual === 'YEARLY' ? 'year' : 'month';
  const end = dayNumber(asOf);
  const from = opts.from ? dayNumber(opts.from) : null;
  for (let n = 0; n < 1200; n++) {
    const d = addPeriods(joinDate, n, unit);
    if (dayNumber(d) > end) break;
    if (from !== null && dayNumber(d) < from) continue;
    const key = unit === 'year' ? `ACCRUAL:Y:${ymd(d)}` : `ACCRUAL:M:${ymd(d).slice(0, 7)}`;
    if (opts.done?.has(key)) continue;
    out.push({ key, date: d, amount });
  }
  return out;
}

/** The next day something will be earned (for "next +2.5 days on …"). */
export function nextAccrual(policy: Pick<LeavePolicyRules, 'annualDays' | 'accrual'>, joinDate: Date, asOf: Date): { date: Date; amount: number } | null {
  const amount = accrualAmount(policy);
  if (!(amount > 0)) return null;
  const unit = policy.accrual === 'YEARLY' ? 'year' : 'month';
  const end = dayNumber(asOf);
  for (let n = 0; n < 1200; n++) {
    const d = addPeriods(joinDate, n, unit);
    if (dayNumber(d) > end) return { date: d, amount };
  }
  return null;
}

/** Days actually added given the balance: never above maxBalance, never negative. */
export function cappedAmount(amount: number, balance: number, maxBalance: number): number {
  return round2(Math.max(0, Math.min(amount, maxBalance - balance)));
}

/** Can a leave of `days` be taken with `balance`? */
export function canTake(policy: Pick<LeavePolicyRules, 'advanceDays'>, balance: number, days: number): boolean {
  return balance - days >= -policy.advanceDays - 1e-9;
}
