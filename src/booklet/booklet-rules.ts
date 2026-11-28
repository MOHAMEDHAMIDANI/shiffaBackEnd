/**
 * Pure carnet de santé rules (no database), unit-tested in booklet-rules.spec.ts.
 */

const DAY_MS = 86_400_000;

export function toDay(d: string | Date): Date {
  const x = typeof d === 'string' ? new Date(`${d.slice(0, 10)}T00:00:00Z`) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  return x;
}
export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}
export function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ─── Vaccination plan ─────────────────────────────────────────────────────────

export type DoseStatus = 'DONE' | 'DUE' | 'OVERDUE' | 'UPCOMING' | 'MISSED';

export interface PlanDose {
  id: string;
  code: string;
  vaccineId: string;
  label: string;
  ageDays: number;
  ageMaxDays: number | null;
  sex: 'M' | 'F' | null;
  context: string;
  repeatEveryDays: number | null;
}

export interface GivenDose {
  id: string;
  vaccineId: string | null;
  scheduleDoseId: string | null;
  administeredOn: string;
  verified: boolean;
}

export interface PlannedDose {
  doseId: string;
  code: string;
  vaccineId: string;
  label: string;
  dueOn: string;
  status: DoseStatus;
  givenId: string | null;
  givenOn: string | null;
  verified: boolean;
}

/** Days before the due date when a dose becomes "due", and grace before "overdue". */
export const DUE_WINDOW_DAYS = 7;
export const OVERDUE_GRACE_DAYS = 30;

/**
 * Lays the national calendar on a person: each scheduled dose is matched to a
 * given dose (explicit schedule link first, then same vaccine in date order),
 * and gets DONE / DUE / OVERDUE / UPCOMING / MISSED (past the age limit:
 * catch-up to discuss with the doctor). Repeating doses (adult dT every 10
 * years) are due again after the last one.
 */
export function vaccinationPlan(
  birthDate: string | null,
  sex: 'M' | 'F' | null,
  doses: PlanDose[],
  given: GivenDose[],
  today: Date = new Date(),
): PlannedDose[] {
  if (!birthDate) return [];
  const dob = toDay(birthDate);
  const now = toDay(today);
  const used = new Set<string>();
  const out: PlannedDose[] = [];
  const applicable = doses
    .filter((d) => !d.sex || !sex || d.sex === sex)
    .sort((a, b) => a.ageDays - b.ageDays);

  const pick = (d: PlanDose): GivenDose | undefined => {
    const explicit = given.find((g) => !used.has(g.id) && g.scheduleDoseId === d.id);
    if (explicit) return explicit;
    return given
      .filter((g) => !used.has(g.id) && !g.scheduleDoseId && g.vaccineId === d.vaccineId)
      .sort((a, b) => a.administeredOn.localeCompare(b.administeredOn))[0];
  };

  for (const d of applicable) {
    if (d.repeatEveryDays) {
      const ofVaccine = given
        .filter((g) => g.vaccineId === d.vaccineId)
        .sort((a, b) => b.administeredOn.localeCompare(a.administeredOn));
      const last = ofVaccine[0];
      const firstDue = addDays(dob, d.ageDays);
      const due = last ? addDays(toDay(last.administeredOn), d.repeatEveryDays) : firstDue;
      const effectiveDue = due < firstDue ? firstDue : due;
      out.push({
        doseId: d.id,
        code: d.code,
        vaccineId: d.vaccineId,
        label: d.label,
        dueOn: iso(effectiveDue),
        status: statusFor(effectiveDue, null, now),
        givenId: null,
        givenOn: last?.administeredOn ?? null,
        verified: !!last?.verified,
      });
      continue;
    }
    const due = addDays(dob, d.ageDays);
    const g = pick(d);
    if (g) used.add(g.id);
    const limit = d.ageMaxDays != null ? addDays(dob, d.ageMaxDays) : null;
    out.push({
      doseId: d.id,
      code: d.code,
      vaccineId: d.vaccineId,
      label: d.label,
      dueOn: iso(due),
      status: g ? 'DONE' : statusFor(due, limit, now),
      givenId: g?.id ?? null,
      givenOn: g?.administeredOn ?? null,
      verified: !!g?.verified,
    });
  }
  return out;
}

function statusFor(due: Date, limit: Date | null, now: Date): DoseStatus {
  if (limit && now > limit) return 'MISSED';
  if (now < addDays(due, -DUE_WINDOW_DAYS)) return 'UPCOMING';
  if (now > addDays(due, OVERDUE_GRACE_DAYS)) return 'OVERDUE';
  return 'DUE';
}

// ─── WHO growth (LMS) ─────────────────────────────────────────────────────────

export interface Lms {
  l: number;
  m: number;
  s: number;
}

/** z-score of a measurement x for LMS parameters (WHO method). */
export function zScore(x: number, { l, m, s }: Lms): number {
  if (x <= 0 || m <= 0 || s <= 0) return NaN;
  if (Math.abs(l) < 1e-9) return Math.log(x / m) / s;
  return (Math.pow(x / m, l) - 1) / (l * s);
}

/** Value at a z-score (to draw percentile curves). */
export function valueAtZ(z: number, { l, m, s }: Lms): number {
  if (Math.abs(l) < 1e-9) return m * Math.exp(s * z);
  return m * Math.pow(1 + l * s * z, 1 / l);
}

/** Standard normal CDF (Abramowitz-Stegun), percentile 0-100. */
export function percentileOfZ(z: number): number {
  if (!Number.isFinite(z)) return NaN;
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return (z > 0 ? 1 - p : p) * 100;
}

/** z-scores of the classic percentile curves P3 / P15 / P50 / P85 / P97. */
export const PERCENTILE_Z: Record<string, number> = { P3: -1.881, P15: -1.036, P50: 0, P85: 1.036, P97: 1.881 };

// ─── Screenings ───────────────────────────────────────────────────────────────

export interface ScreeningRuleLite {
  id: string;
  code: string;
  sex: 'M' | 'F' | null;
  ageMinYears: number;
  ageMaxYears: number | null;
  intervalMonths: number;
  conditionCodes: string[];
}

export function ageYears(birthDate: string | null, today: Date = new Date()): number | null {
  if (!birthDate) return null;
  return daysBetween(toDay(birthDate), toDay(today)) / 365.25;
}

/** Rules that apply to this person (age, sex, conditions such as diabetes). */
export function applicableScreenings(
  rules: ScreeningRuleLite[],
  birthDate: string | null,
  sex: 'M' | 'F' | null,
  conditionCodes: string[],
  today: Date = new Date(),
): ScreeningRuleLite[] {
  const age = ageYears(birthDate, today);
  const codes = new Set(conditionCodes.map((c) => c.toUpperCase()));
  return rules.filter((r) => {
    if (r.sex && sex && r.sex !== sex) return false;
    if (r.sex && !sex) return false;
    if (age === null) return r.conditionCodes.length > 0 && r.conditionCodes.some((c) => codes.has(c.toUpperCase()));
    if (age < r.ageMinYears) return false;
    if (r.ageMaxYears != null && age > r.ageMaxYears) return false;
    if (r.conditionCodes.length && !r.conditionCodes.some((c) => codes.has(c.toUpperCase()))) return false;
    return true;
  });
}

export function nextScreening(lastDone: string | null, intervalMonths: number, today: Date = new Date()) {
  const now = toDay(today);
  if (!lastDone) return { nextOn: iso(now), status: 'DUE' as const };
  const next = addDays(toDay(lastDone), Math.round(intervalMonths * 30.4375));
  return { nextOn: iso(next), status: next <= now ? ('DUE' as const) : ('OK' as const) };
}

// ─── Pregnancy ────────────────────────────────────────────────────────────────

/** Expected delivery date (Naegele: last period + 280 days). */
export function expectedDelivery(lmp: string): string {
  return iso(addDays(toDay(lmp), 280));
}

export function pregnancyWeeks(lmp: string, today: Date = new Date()): { weeks: number; days: number; trimester: 1 | 2 | 3 } {
  const total = Math.max(0, daysBetween(toDay(lmp), toDay(today)));
  const weeks = Math.floor(total / 7);
  return { weeks, days: total % 7, trimester: weeks < 14 ? 1 : weeks < 28 ? 2 : 3 };
}
