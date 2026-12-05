/**
 * Periodontal chart: validation and summary.
 *
 * A charted tooth has six sites, three on each face, always in the order
 * [mesial, middle, distal]:
 *   pocketDepths[tooth]      = { buccal: [pd, pd, pd], lingual: [pd, pd, pd] }   (mm, 0..15, null = not probed)
 *   recession[tooth]         = same shape: gingival margin, + recession / − overgrowth (mm, −5..15)
 *   bleedingOnProbing[tooth] = same shape, booleans
 *   mobility[tooth]          = 0..3 (Miller)
 *   furcation[tooth]         = 0..3 (Hamp), multi-rooted teeth only
 * A permanent tooth absent from pocketDepths is not charted (missing).
 */
import { BadRequestException } from '@nestjs/common';

export const FACES = ['buccal', 'lingual'] as const;
type Face = (typeof FACES)[number];
type Sites<T> = Record<Face, (T | null)[]>;

/** Permanent teeth, FDI. */
export const PERIO_TEETH = [1, 2, 3, 4].flatMap((q) => Array.from({ length: 8 }, (_, i) => q * 10 + i + 1));
/** Teeth that can have a furcation: molars and upper first premolars. */
export const FURCATION_TEETH = new Set(PERIO_TEETH.filter((n) => n % 10 >= 6 || n === 14 || n === 24));

export interface PerioInput {
  pocketDepths: unknown;
  recession?: unknown;
  bleedingOnProbing?: unknown;
  mobility?: unknown;
  furcation?: unknown;
}
export interface PerioData {
  pocketDepths: Record<string, Sites<number>>;
  recession: Record<string, Sites<number>>;
  bleedingOnProbing: Record<string, Sites<boolean>>;
  mobility: Record<string, number>;
  furcation: Record<string, number>;
}

const bad = (msg: string) => new BadRequestException(msg);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function sites<T>(raw: unknown, tooth: string, what: string, cell: (v: unknown) => T | null): Sites<T> {
  if (!isObj(raw)) throw bad(`${what} ${tooth}: { buccal, lingual } expected`);
  const out = {} as Sites<T>;
  for (const f of FACES) {
    const arr = raw[f] ?? [null, null, null];
    if (!Array.isArray(arr) || arr.length !== 3) throw bad(`${what} ${tooth}.${f}: 3 sites expected`);
    out[f] = arr.map(cell);
  }
  for (const k of Object.keys(raw)) if (!(FACES as readonly string[]).includes(k)) throw bad(`${what} ${tooth}: unknown face ${k}`);
  return out;
}
const intIn = (min: number, max: number, what: string) => (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw bad(`${what}: ${min}..${max} expected`);
  return v;
};
const bool = (v: unknown): boolean | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'boolean') throw bad('bleeding: true/false expected');
  return v;
};

function perTooth<T>(raw: unknown, what: string, fn: (v: unknown, tooth: string) => T, allowed: (n: number) => boolean = () => true) {
  if (raw === undefined || raw === null) return {} as Record<string, T>;
  if (!isObj(raw)) throw bad(`${what}: object keyed by tooth expected`);
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(raw)) {
    const n = Number(k);
    if (!PERIO_TEETH.includes(n)) throw bad(`${what}: unknown tooth ${k}`);
    if (!allowed(n)) throw bad(`${what}: tooth ${k} has no furcation`);
    out[String(n)] = fn(v, k);
  }
  return out;
}

/** Validates and normalises a chart; throws 400 on anything malformed. */
export function normalizePerio(input: PerioInput): PerioData {
  const pocketDepths = perTooth(input.pocketDepths, 'pocketDepths', (v, t) => sites(v, t, 'pocketDepths', intIn(0, 15, 'pocket depth')));
  if (!Object.keys(pocketDepths).length) throw bad('pocketDepths: at least one tooth');
  const charted = (n: number) => String(n) in pocketDepths;
  const onlyCharted = <T>(rec: Record<string, T>, what: string) => {
    for (const k of Object.keys(rec)) if (!charted(Number(k))) throw bad(`${what}: tooth ${k} is not charted`);
    return rec;
  };
  return {
    pocketDepths,
    recession: onlyCharted(perTooth(input.recession, 'recession', (v, t) => sites(v, t, 'recession', intIn(-5, 15, 'gingival margin'))), 'recession'),
    bleedingOnProbing: onlyCharted(perTooth(input.bleedingOnProbing, 'bleedingOnProbing', (v, t) => sites(v, t, 'bleedingOnProbing', bool)), 'bleedingOnProbing'),
    mobility: onlyCharted(perTooth(input.mobility, 'mobility', (v) => intIn(0, 3, 'mobility')(v) ?? 0), 'mobility'),
    furcation: onlyCharted(perTooth(input.furcation, 'furcation', (v) => intIn(0, 3, 'furcation')(v) ?? 0, (n) => FURCATION_TEETH.has(n)), 'furcation'),
  };
}

export interface PerioSummary {
  teeth: number;
  sites: number;
  meanPd: number | null;
  /** % of probed sites ≥ 4 mm / ≥ 6 mm */
  pct4: number | null;
  pct6: number | null;
  /** % of probed sites that bled (null when bleeding was not charted) */
  bopPct: number | null;
  maxCal: number | null;
  meanCal: number | null;
  /** Interdental CAL drives the 2017 stage: I 1-2, II 3-4, III/IV ≥ 5 mm. */
  stageHint: 'none' | 'I' | 'II' | 'III' | null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Clinical attachment level per site = pocket depth + gingival margin (recession). */
export function perioSummary(d: Pick<PerioData, 'pocketDepths' | 'recession' | 'bleedingOnProbing'>): PerioSummary {
  let n = 0, sum = 0, ge4 = 0, ge6 = 0, bleedN = 0, bled = 0, calN = 0, calSum = 0, maxCal = -Infinity, maxInterCal = -Infinity;
  const teeth = Object.keys(d.pocketDepths).length;
  for (const [tooth, pd] of Object.entries(d.pocketDepths)) {
    for (const f of FACES) {
      pd[f].forEach((p, i) => {
        if (p === null) return;
        n++; sum += p; if (p >= 4) ge4++; if (p >= 6) ge6++;
        const b = d.bleedingOnProbing?.[tooth]?.[f]?.[i];
        if (b !== null && b !== undefined) bleedN++;
        if (b) bled++;
        const g = d.recession?.[tooth]?.[f]?.[i] ?? 0;
        const cal = Math.max(0, p + g);
        calN++; calSum += cal; maxCal = Math.max(maxCal, cal);
        if (i !== 1) maxInterCal = Math.max(maxInterCal, cal);
      });
    }
  }
  if (!n) return { teeth, sites: 0, meanPd: null, pct4: null, pct6: null, bopPct: null, maxCal: null, meanCal: null, stageHint: null };
  // indicative only: without a pocket ≥ 4 mm, attachment figures come from margins entered at 0
  const stageHint = !ge4 ? 'none' : maxInterCal >= 5 ? 'III' : maxInterCal >= 3 ? 'II' : maxInterCal >= 1 ? 'I' : 'none';
  return {
    teeth,
    sites: n,
    meanPd: r1(sum / n),
    pct4: Math.round((ge4 / n) * 100),
    pct6: Math.round((ge6 / n) * 100),
    // over every probed site (a site without a mark did not bleed); null if bleeding was not charted at all
    bopPct: bleedN ? Math.round((bled / n) * 100) : null,
    maxCal,
    meanCal: r1(calSum / calN),
    stageHint,
  };
}
