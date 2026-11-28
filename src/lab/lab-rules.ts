/**
 * Pure LIS rules (no database): reference-range choice, abnormal flags,
 * delta check and calculated tests. Unit-tested in lab-rules.spec.ts.
 */

export type LabFlag = 'N' | 'L' | 'H' | 'LL' | 'HH' | 'A';
export type Sex = 'M' | 'F' | null;

export interface RangeRow {
  clinicId?: string | null;
  sex?: string | null;
  ageMinDays?: number | null;
  ageMaxDays?: number | null;
  low?: number | string | null;
  high?: number | string | null;
  criticalLow?: number | string | null;
  criticalHigh?: number | string | null;
  text?: string | null;
}

export interface ChoiceOption {
  value: string;
  abnormal?: boolean;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function sexOf(gender: string | null | undefined): Sex {
  if (gender === 'MALE') return 'M';
  if (gender === 'FEMALE') return 'F';
  return null;
}

/** Age in whole days at `at` (null when the birth date is unknown). */
export function ageInDays(birthDate: string | Date | null | undefined, at: Date = new Date()): number | null {
  if (!birthDate) return null;
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return null;
  return Math.floor((at.getTime() - b.getTime()) / 86_400_000);
}

export function ageInYears(birthDate: string | Date | null | undefined, at: Date = new Date()): number | null {
  const d = ageInDays(birthDate, at);
  return d === null ? null : d / 365.25;
}

/**
 * The most specific range for this patient. A lab's own ranges win over the
 * master ranges; then a range that names the sex wins over a sex-less one;
 * then the narrowest age band. Ranges that do not apply are skipped.
 */
export function pickRange(
  ranges: RangeRow[],
  sex: Sex,
  ageDays: number | null,
  clinicId?: string | null,
): RangeRow | null {
  const applies = (r: RangeRow) => {
    if (r.sex && r.sex !== sex) return false;
    if (r.ageMinDays != null && (ageDays === null || ageDays < r.ageMinDays)) return false;
    if (r.ageMaxDays != null && (ageDays === null || ageDays > r.ageMaxDays)) return false;
    return true;
  };
  const score = (r: RangeRow) => {
    let s = 0;
    if (clinicId && r.clinicId === clinicId) s += 1000;
    if (r.sex) s += 100;
    const span =
      r.ageMinDays != null || r.ageMaxDays != null
        ? (r.ageMaxDays ?? 50_000) - (r.ageMinDays ?? 0)
        : 60_000;
    return s + (60_000 - span) / 1000;
  };
  const own = ranges.filter((r) => !r.clinicId || r.clinicId === clinicId);
  const candidates = own.filter(applies).sort((a, b) => score(b) - score(a));
  return candidates[0] ?? null;
}

/** Abnormal flag for a numeric value against a range. */
export function numericFlag(value: number, range: RangeRow | null): LabFlag {
  if (!range) return 'N';
  const cl = num(range.criticalLow);
  const ch = num(range.criticalHigh);
  const lo = num(range.low);
  const hi = num(range.high);
  if (cl !== null && value < cl) return 'LL';
  if (ch !== null && value > ch) return 'HH';
  if (lo !== null && value < lo) return 'L';
  if (hi !== null && value > hi) return 'H';
  return 'N';
}

export function choiceFlag(value: string, choices: ChoiceOption[] | null | undefined): LabFlag {
  const hit = (choices ?? []).find((c) => c.value === value);
  return hit?.abnormal ? 'A' : 'N';
}

export function isCritical(flag: LabFlag): boolean {
  return flag === 'LL' || flag === 'HH';
}

/**
 * Delta check: the change from the patient's previous validated value is
 * larger than the test's allowed percentage (e.g. Hb −25 % in two days).
 */
export function deltaExceeded(current: number, previous: number | null, deltaPct: number | null | undefined): boolean {
  const limit = num(deltaPct);
  if (previous === null || limit === null || previous === 0) return false;
  return (Math.abs(current - previous) / Math.abs(previous)) * 100 > limit;
}

export function roundTo(value: number, decimals: number): number {
  const f = 10 ** Math.max(0, Math.min(6, decimals));
  return Math.round(value * f) / f;
}

// ─── Calculated tests ────────────────────────────────────────────────────────

export interface FormulaContext {
  /** values of the other tests of the same order, by test code */
  values: Record<string, number | null | undefined>;
  sex: Sex;
  ageYears: number | null;
}

export interface FormulaDef {
  /** test codes the formula needs (added to the order automatically) */
  needs: string[];
  compute(ctx: FormulaContext): number | null;
}

export const FORMULAS: Record<string, FormulaDef> = {
  /**
   * CKD-EPI 2021 (race-free). Creatinine is entered in mg/L (Algerian
   * labs); the equation uses mg/dL. Adults only.
   */
  CKD_EPI_2021: {
    needs: ['CREAT'],
    compute: ({ values, sex, ageYears }) => {
      const creatMgL = values.CREAT;
      if (creatMgL == null || creatMgL <= 0 || !sex || ageYears === null || ageYears < 18) return null;
      const scr = creatMgL / 10;
      const k = sex === 'F' ? 0.7 : 0.9;
      const a = sex === 'F' ? -0.241 : -0.302;
      const egfr =
        142 *
        Math.min(scr / k, 1) ** a *
        Math.max(scr / k, 1) ** -1.2 *
        0.9938 ** ageYears *
        (sex === 'F' ? 1.012 : 1);
      return egfr;
    },
  },
  /** Friedewald, g/L: LDL = CT − HDL − TG / 5. Not valid when TG > 3.4 g/L. */
  FRIEDEWALD: {
    needs: ['CT', 'HDL', 'TG'],
    compute: ({ values }) => {
      const { CT, HDL, TG } = values;
      if (CT == null || HDL == null || TG == null || TG > 3.4) return null;
      return CT - HDL - TG / 5;
    },
  },
};

/** Codes a calculated test needs, so ordering "DFG" alone also orders creatinine. */
export function formulaDependencies(formula: string | null | undefined): string[] {
  return (formula && FORMULAS[formula]?.needs) || [];
}

export function computeFormula(formula: string | null | undefined, ctx: FormulaContext): number | null {
  const def = formula ? FORMULAS[formula] : undefined;
  if (!def) return null;
  const v = def.compute(ctx);
  return v === null || !Number.isFinite(v) ? null : v;
}

// ─── Specimens ───────────────────────────────────────────────────────────────

/** Barcode printed on a tube: L + yymmdd + 4-digit daily sequence. */
export function specimenBarcode(day: Date, seq: number): string {
  const yy = String(day.getFullYear() % 100).padStart(2, '0');
  const mm = String(day.getMonth() + 1).padStart(2, '0');
  const dd = String(day.getDate()).padStart(2, '0');
  return `L${yy}${mm}${dd}${String(seq).padStart(4, '0')}`;
}

/** One tube per (tube type, specimen type): items sharing them share a tube. */
export function tubeKey(tube: string, specimenType: string): string {
  return `${tube}|${specimenType}`;
}

/** Loose match used to suggest catalog entries for a doctor's free-text test. */
export function normalizeTestName(s: string): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// ─── Quality control (Westgard) ──────────────────────────────────────────────

export type WestgardRule = '1-2s' | '1-3s' | '2-2s' | 'R-4s' | '4-1s' | '10x';

/** Rules that reject the run (1-2s is only a warning). */
export const REJECTING_RULES: WestgardRule[] = ['1-3s', '2-2s', 'R-4s', '4-1s', '10x'];

export function qcZ(value: number, mean: number, sd: number): number {
  return sd > 0 ? (value - mean) / sd : 0;
}

/**
 * Westgard rules for the newest control value, given the previous z-scores
 * of the same material (oldest first).
 */
export function westgard(z: number, previous: number[]): WestgardRule[] {
  const seq = [...previous, z];
  const last = (n: number) => seq.slice(-n);
  const out: WestgardRule[] = [];
  if (Math.abs(z) > 2) out.push('1-2s');
  if (Math.abs(z) > 3) out.push('1-3s');
  const two = last(2);
  if (two.length === 2 && ((two[0] > 2 && two[1] > 2) || (two[0] < -2 && two[1] < -2))) out.push('2-2s');
  if (two.length === 2 && ((two[0] > 2 && two[1] < -2) || (two[0] < -2 && two[1] > 2))) out.push('R-4s');
  const four = last(4);
  if (four.length === 4 && (four.every((v) => v > 1) || four.every((v) => v < -1))) out.push('4-1s');
  const ten = last(10);
  if (ten.length === 10 && (ten.every((v) => v > 0) || ten.every((v) => v < 0))) out.push('10x');
  return out;
}
