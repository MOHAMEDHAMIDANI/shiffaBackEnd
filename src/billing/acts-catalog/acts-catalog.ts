import { SPECIALTIES, SpecialtyDef } from 'src/specialty/catalog/specialties.data';
import { getSpecialty } from 'src/specialty/catalog/specialty-catalog.service';
import { ACTS, ActDef } from './acts.data';

export { ACTS, ActDef };

const BY_KEY = new Map<string, SpecialtyDef>(SPECIALTIES.map((s) => [s.key, s]));

/** Keys an act may be filed under for this specialty: itself, its parent, and their groups. */
function scopesOf(key: string): Set<string> {
  const out = new Set<string>();
  let s = BY_KEY.get(key);
  while (s) {
    out.add(s.key);
    out.add(`@${s.group}`);
    s = s.parent ? BY_KEY.get(s.parent) : undefined;
  }
  return out;
}

/** Common acts of a specialty (stored text or catalog key), most specific first. */
export function actsForSpecialty(raw: string | null | undefined): ActDef[] {
  const def = getSpecialty(raw);
  if (!def) return ACTS.filter((a) => a.for.includes('@GENERAL'));
  const scopes = scopesOf(def.key);
  const rank = (a: ActDef) => (a.for.includes(def.key) ? 0 : a.for.some((f) => !f.startsWith('@') && scopes.has(f)) ? 1 : 2);
  return ACTS.filter((a) => a.for.some((f) => scopes.has(f))).sort((x, y) => rank(x) - rank(y));
}

export const actByCode = (code: string | null | undefined): ActDef | undefined =>
  code ? ACTS.find((a) => a.code.toLowerCase() === code.toLowerCase()) : undefined;

/** Accent/case-insensitive form used to match typed text with act names. */
export const normalizeActName = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();
