/**
 * Pure functions shared by every record type: validate the input against the
 * definition, compute derived values, raise flags, and serialize the
 * definition for the website (functions removed).
 */
import type {
  BilateralField,
  ComputeContext,
  ComputedField,
  EpisodeKindDef,
  FlagRule,
  InputField,
  MapPointField,
  RecordTypeDef,
} from './types';
import { JOINT_SETS, MAP_VIEWS, MARKS_MAX, MARK_NOTE_MAX } from './types';
import type { JointsField } from './types';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface ValidationResult {
  data: Record<string, any>;
  errors: Array<{ field: string; message: string }>;
}

function isEmpty(v: unknown) {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

/**
 * Optional 3D position of a spot or mark placed on a 3D model (millimetres in the
 * model's frame) and the surface normal there. Kept only when well formed; the 2D
 * x / y stay the reference (PDFs and 2D views use them).
 */
function vec3(raw: unknown, limit: number, digits: number): [number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 3) return undefined;
  const v = raw.map(Number);
  if (v.some((n) => !Number.isFinite(n) || Math.abs(n) > limit)) return undefined;
  const k = 10 ** digits;
  return v.map((n) => Math.round(n * k) / k) as [number, number, number];
}
function with3d<T extends object>(out: T, src: any): T {
  const p3 = vec3(src?.p3, 5000, 1);
  if (!p3) return out;
  const n3 = vec3(src?.n3, 1.01, 3);
  return { ...out, p3, ...(n3 ? { n3 } : {}) };
}

/** Validate / coerce one scalar against a field shape. Returns [value, error]. */
function scalar(f: { type: string } & Record<string, any>, raw: unknown): [any, string | null] {
  switch (f.type) {
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
      if (!Number.isFinite(n)) return [null, 'must be a number'];
      if (f.min != null && n < f.min) return [null, `must be at least ${f.min}`];
      if (f.max != null && n > f.max) return [null, `must be at most ${f.max}`];
      const d = f.decimals ?? 2;
      return [Math.round(n * 10 ** d) / 10 ** d, null];
    }
    case 'text': {
      if (typeof raw !== 'string') return [null, 'must be text'];
      const s = raw.trim();
      if (s.length > (f.maxLength ?? 2000)) return [null, 'is too long'];
      return [s, null];
    }
    case 'select': {
      const v = String(raw);
      return f.options.some((o: any) => o.value === v) ? [v, null] : [null, 'is not a valid choice'];
    }
    case 'multi': {
      if (!Array.isArray(raw)) return [null, 'must be a list'];
      const vals = Array.from(new Set(raw.map(String)));
      if (vals.some((v) => !f.options.some((o: any) => o.value === v))) return [null, 'has an invalid choice'];
      return [vals, null];
    }
    case 'boolean':
      if (typeof raw === 'boolean') return [raw, null];
      if (raw === 'true' || raw === 'false') return [raw === 'true', null];
      return [null, 'must be yes or no'];
    case 'date':
      return typeof raw === 'string' && DAY.test(raw) && !Number.isNaN(Date.parse(raw)) ? [raw, null] : [null, 'must be a date'];
    case 'mapPoint': {
      const p = raw as Record<string, unknown>;
      const views = Object.keys(MAP_VIEWS[f.map as MapPointField['map']] ?? {});
      const x = Number(p?.x), y = Number(p?.y);
      if (!p || typeof p !== 'object' || !views.includes(String(p.view))) return [null, 'is not a valid spot'];
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) return [null, 'is not a valid spot'];
      return [with3d({ view: String(p.view), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }, p), null];
    }
    case 'marks': {
      if (!Array.isArray(raw)) return [null, 'must be a list'];
      if (raw.length > MARKS_MAX) return [null, `at most ${MARKS_MAX} marks`];
      const out: Array<{ side: string; x: number; y: number; note: string; p3?: number[]; n3?: number[] }> = [];
      for (const m of raw as any[]) {
        const x = Number(m?.x), y = Number(m?.y);
        const note = typeof m?.note === 'string' ? m.note.trim() : '';
        if (!['right', 'left'].includes(m?.side)) return [null, 'has a mark without a side'];
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) return [null, 'has a mark off the picture'];
        if (note.length > MARK_NOTE_MAX) return [null, 'has a note that is too long'];
        out.push(with3d({ side: m.side, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, note }, m));
      }
      return [out, null];
    }
    case 'joints': {
      const j = raw as Record<string, unknown>;
      if (!j || typeof j !== 'object' || Array.isArray(j)) return [null, 'is not a joint count'];
      const valid = JOINT_SETS[f.set as JointsField['set']] ?? [];
      const out: Record<'tender' | 'swollen', string[]> = { tender: [], swollen: [] };
      for (const k of ['tender', 'swollen'] as const) {
        const list = j[k] ?? [];
        if (!Array.isArray(list)) return [null, 'is not a joint count'];
        const ids = Array.from(new Set(list.map(String)));
        if (ids.some((id) => !valid.includes(id))) return [null, 'has an unknown joint'];
        out[k] = valid.filter((id) => ids.includes(id)); // canonical order
      }
      return [out, null];
    }
    default:
      return [null, 'unknown field type'];
  }
}

/** Keep only known fields, coerce types, enforce ranges and required fields. */
export function validateData(fields: InputField[], input: Record<string, any> | null | undefined): ValidationResult {
  const src = input ?? {};
  const data: Record<string, any> = {};
  const errors: ValidationResult['errors'] = [];
  for (const f of fields) {
    const raw = src[f.key];
    if (f.type === 'bilateral') {
      const pair = (raw ?? {}) as Record<string, unknown>;
      const out: Record<string, any> = {};
      for (const side of ['right', 'left'] as const) {
        if (isEmpty(pair[side])) continue;
        const [v, err] = scalar((f as BilateralField).of as any, pair[side]);
        if (err) errors.push({ field: `${f.key}.${side}`, message: err });
        else out[side] = v;
      }
      if (Object.keys(out).length) data[f.key] = out;
      else if (f.required) errors.push({ field: f.key, message: 'is required' });
      continue;
    }
    if (isEmpty(raw)) {
      if (f.required) errors.push({ field: f.key, message: 'is required' });
      continue;
    }
    const [v, err] = scalar(f as any, raw);
    if (err) errors.push({ field: f.key, message: err });
    else data[f.key] = v;
  }
  return { data, errors };
}

export function computeValues(computed: ComputedField[] | undefined, data: Record<string, any>, ctx: ComputeContext) {
  const out: Record<string, number | string> = {};
  for (const c of computed ?? []) {
    try {
      const v = c.compute({ ...data, ...out }, ctx);
      if (v !== null && v !== undefined && !(typeof v === 'number' && !Number.isFinite(v))) out[c.key] = v;
    } catch {
      /* a computed value never blocks saving */
    }
  }
  return out;
}

export function evaluateFlags(flags: FlagRule[] | undefined, values: Record<string, any>, ctx: ComputeContext) {
  const out: Array<{ key: string; level: FlagRule['level']; label: FlagRule['label'] }> = [];
  for (const f of flags ?? []) {
    try {
      if (f.when(values, ctx)) out.push({ key: f.key, level: f.level, label: f.label });
    } catch {
      /* ignore */
    }
  }
  return out;
}

/**
 * Values of a normal exam: every select / multi with a NORMAL option (both sides
 * for right/left fields), then the record type's own `normal` values. Text values
 * stay in the three languages ({ fr, en, ar }); the form picks the doctor's one.
 */
export function normalPreset(def: RecordTypeDef): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  const hasNormal = (f: { options?: { value: string }[] }) => !!f.options?.some((o) => o.value === 'NORMAL');
  for (const f of def.fields) {
    if (f.type === 'select' && hasNormal(f)) out[f.key] = 'NORMAL';
    else if (f.type === 'multi' && hasNormal(f)) out[f.key] = ['NORMAL'];
    else if (f.type === 'bilateral' && f.of.type === 'select' && hasNormal(f.of)) out[f.key] = { right: 'NORMAL', left: 'NORMAL' };
  }
  Object.assign(out, def.normal ?? {});
  return Object.keys(out).length ? out : null;
}

/** A normal preset in one language (text values picked from { fr, en, ar }). */
export function resolvePreset(v: unknown, lang: Lang): any {
  if (Array.isArray(v)) return v.map((x) => resolvePreset(x, lang));
  if (v && typeof v === 'object') {
    const o = v as Record<string, any>;
    if (typeof o.fr === 'string' && typeof o.en === 'string') return o[lang] ?? o.fr;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, resolvePreset(x, lang)]));
  }
  return v;
}

/** Definition without functions, for GET /specialty/record-types. */
export function serializeRecordType(def: RecordTypeDef) {
  return {
    key: def.key,
    module: def.module,
    label: def.label,
    episodeKind: def.episodeKind ?? null,
    closesEpisode: def.closesEpisode ?? null,
    sections: def.sections ?? {},
    fields: def.fields,
    computed: (def.computed ?? []).map(({ compute, ...c }) => c),
    flags: (def.flags ?? []).map(({ when, ...f }) => f),
    charts: def.charts ?? [],
    summary: def.summary ?? def.fields.slice(0, 4).map((f) => f.key),
    printable: !!def.printable,
    normal: normalPreset(def),
    attachments: !!def.attachments,
    confidential: !!def.confidential,
    patientDiary: !!def.patientDiary,
  };
}

export function serializeEpisodeKind(def: EpisodeKindDef) {
  return {
    key: def.key,
    module: def.module,
    label: def.label,
    fields: def.fields,
    computed: (def.computed ?? []).map(({ compute, ...c }) => c),
    flags: (def.flags ?? []).map(({ when, ...f }) => f),
    closeStatuses: def.closeStatuses,
  };
}

// ─── Date helpers for compute functions ───────────────────────────────────

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

export function addDays(day: string, n: number): string {
  const d = new Date(Date.parse(day) + n * 86400000);
  return d.toISOString().slice(0, 10);
}

/** Age in whole years on a given day. */
export function ageOn(dob: string | null, day: string): number | null {
  if (!dob) return null;
  const b = new Date(dob);
  const d = new Date(day);
  let a = d.getUTCFullYear() - b.getUTCFullYear();
  if (d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

// ─── Display (PDFs and other server-side text) ────────────────────────────

type Lang = 'fr' | 'en' | 'ar';
const YES: Record<Lang, string> = { fr: 'Oui', en: 'Yes', ar: 'نعم' };
const NO: Record<Lang, string> = { fr: 'Non', en: 'No', ar: 'لا' };
const SIDES: Record<Lang, [string, string]> = { fr: ['D', 'G'], en: ['R', 'L'], ar: ['يمين', 'يسار'] };
const EYE_SIDES: Record<Lang, [string, string]> = { fr: ['OD', 'OG'], en: ['RE', 'LE'], ar: ['العين اليمنى', 'العين اليسرى'] };
const EAR_SIDES: Record<Lang, [string, string]> = { fr: ['OD', 'OG'], en: ['Right ear', 'Left ear'], ar: ['الأذن اليمنى', 'الأذن اليسرى'] };
const MARKS_WORD: Record<Lang, string> = { fr: 'repère(s)', en: 'mark(s)', ar: 'علامة' };
const JOINT_WORDS: Record<Lang, { tender: string; swollen: string; none: string }> = {
  fr: { tender: 'Douloureuses', swollen: 'Gonflées', none: 'aucune' },
  en: { tender: 'Tender', swollen: 'Swollen', none: 'none' },
  ar: { tender: 'مؤلمة', swollen: 'متورمة', none: 'لا شيء' },
};
const JOINT_NAMES: Record<Lang, Record<string, string>> = {
  fr: { SHOULDER: 'épaule', ELBOW: 'coude', WRIST: 'poignet', KNEE: 'genou', MCP: 'MCP', PIP: 'IPP', IP: 'IP pouce' },
  en: { SHOULDER: 'shoulder', ELBOW: 'elbow', WRIST: 'wrist', KNEE: 'knee', MCP: 'MCP', PIP: 'PIP', IP: 'thumb IP' },
  ar: { SHOULDER: 'الكتف', ELBOW: 'المرفق', WRIST: 'الرسغ', KNEE: 'الركبة', MCP: 'MCP', PIP: 'PIP', IP: 'IP الإبهام' },
};
/** "épaule D", "MCP2 G", "IP pouce D". */
export function jointName(id: string, lang: Lang = 'fr'): string {
  const [joint, s] = id.split('_');
  const side = SIDES[lang][s === 'R' ? 0 : 1];
  const m = /^(MCP|PIP)(\d)$/.exec(joint);
  const names = JOINT_NAMES[lang];
  const name = !m ? names[joint] ?? joint : m[1] === 'PIP' && m[2] === '1' ? names.IP : `${names[m[1]]}${m[2]}`;
  return `${name} ${side}`;
}

function frDate(day: string, lang: Lang) {
  if (!DAY.test(day)) return day;
  const [y, m, d] = day.split('-');
  return lang === 'en' ? `${y}-${m}-${d}` : `${d}/${m}/${y}`;
}

function scalarText(f: Record<string, any>, v: any, lang: Lang): string {
  if (v === null || v === undefined || v === '') return '';
  switch (f.type) {
    case 'select': return f.options?.find((o: any) => o.value === v)?.label?.[lang] ?? String(v);
    case 'multi': return (Array.isArray(v) ? v : []).map((x) => f.options?.find((o: any) => o.value === x)?.label?.[lang] ?? x).join(', ');
    case 'boolean': return v ? YES[lang] : NO[lang];
    case 'number': {
      let t = f.signed && typeof v === 'number' ? `${v > 0 ? '+' : ''}${v.toFixed(f.decimals ?? 2)}` : String(v);
      if (lang === 'fr') t = t.replace('.', ',');
      return f.unit ? `${t}${f.unit === '°' ? '' : ' '}${f.unit}` : t;
    }
    case 'date': return frDate(String(v), lang);
    case 'mapPoint': return MAP_VIEWS[f.map as MapPointField['map']]?.[v?.view]?.[lang] ?? '';
    case 'marks': {
      // "OD : note ; note · OG : note" (unnamed marks are counted)
      const sides = f.drawing === 'eardrum' ? EAR_SIDES[lang] : EYE_SIDES[lang];
      return (['right', 'left'] as const)
        .map((side, i) => {
          const ms = (Array.isArray(v) ? v : []).filter((m: any) => m.side === side);
          if (!ms.length) return '';
          const named = ms.map((m: any) => m.note).filter(Boolean);
          const unnamed = ms.length - named.length;
          const parts = [...named, ...(unnamed ? [`${unnamed} ${MARKS_WORD[lang]}`] : [])];
          return `${sides[i]} : ${parts.join(' ; ')}`;
        })
        .filter(Boolean)
        .join(' · ');
    }
    case 'joints': {
      // "Douloureuses (3) : épaule D, MCP2 D, genou G · Gonflées (1) : poignet D"
      const w = JOINT_WORDS[lang];
      return (['tender', 'swollen'] as const)
        .map((k) => {
          const ids: string[] = Array.isArray(v?.[k]) ? v[k] : [];
          return `${w[k]} (${ids.length})${ids.length ? ` : ${ids.map((id) => jointName(id, lang)).join(', ')}` : ''}`;
        })
        .join(' · ');
    }
    default: return String(v);
  }
}

/** Text of one scalar value against a field shape (a side of a right/left pair, a select…). */
export function formatScalar(f: Record<string, any>, v: any, lang: Lang = 'fr'): string {
  return scalarText(f, v, lang);
}

/** Text of one value (input or computed) of a definition, in one language. */
export function formatValue(
  def: { fields: InputField[]; computed?: ComputedField[] },
  key: string,
  values: Record<string, any>,
  lang: Lang = 'fr',
): string {
  const v = values?.[key];
  const f = def.fields.find((x) => x.key === key);
  if (f?.type === 'bilateral') {
    if (!v || typeof v !== 'object') return '';
    const b = f as BilateralField;
    const [r, l] = [b.sides?.right?.[lang] ?? SIDES[lang][0], b.sides?.left?.[lang] ?? SIDES[lang][1]];
    return [v.right != null ? `${r} ${scalarText(b.of, v.right, lang)}` : '', v.left != null ? `${l} ${scalarText(b.of, v.left, lang)}` : '']
      .filter(Boolean).join(' · ');
  }
  if (f) return scalarText(f, v, lang);
  const c = def.computed?.find((x) => x.key === key);
  if (!c || v === null || v === undefined) return '';
  if (c.format === 'weeks' && typeof v === 'number') return `${Math.floor(v / 7)}+${v % 7} ${lang === 'ar' ? 'أسبوع' : lang === 'en' ? 'wk' : 'SA'}`;
  const coded = c.options?.find((o) => o.value === v);
  if (coded) return coded.label[lang];
  if (typeof v === 'number' && (c.signed || c.unit)) return scalarText({ type: 'number', unit: c.unit, signed: c.signed, decimals: c.decimals }, v, lang);
  return String(v);
}
