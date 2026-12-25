import wilayas from 'src/common/wilayas';

/**
 * Text used to compare what a patient types with names: no accents, no case, no punctuation,
 * and one form for the Arabic letters people mix (أ إ آ → ا, ة → ه, ى → ي).
 */
export function fold(text: unknown): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0621-\u06ff]+/g, ' ')
    .trim();
}

/** The same folding in SQL (no unaccent extension needed). */
export const foldSql = (expr: string) =>
  `translate(lower(coalesce(${expr}, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñأإآةى', 'aaaaaeeeeiiiiooooouuuucnاااهي')`;

const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'et', 'of', 'the', 'in', 'في', 'و']);

/** Words of a search; small words ("de", "la") are dropped unless there is nothing else. */
export function tokens(text: unknown): string[] {
  const all = [...new Set(fold(text).split(' ').filter(Boolean))].slice(0, 8);
  const useful = all.filter((w) => !STOP.has(w));
  return useful.length ? useful : all;
}

/** A word is found at the start of a word; from 4 letters, anywhere in it. */
export function hasWord(folded: string, word: string): boolean {
  if (word.length >= 4) return folded.includes(word);
  const padded = ` ${folded}`;
  return padded.includes(` ${word}`) || padded.includes(` ال${word}`);
}

const WILAYA_BY_NAME = new Map<string, number>();
for (const w of wilayas) for (const n of [w.name, w.ar_name]) if (!WILAYA_BY_NAME.has(fold(n))) WILAYA_BY_NAME.set(fold(n), w.id);
for (const n of ['alger', 'algiers', 'alger centre']) WILAYA_BY_NAME.set(n, 16);

/** Facilities store "Alger", "Algiers" or "الجزائر": all the same wilaya. */
export const wilayaId = (name: unknown): number | null => WILAYA_BY_NAME.get(fold(name)) ?? null;

/** Every way the wilaya is written, to be compared with a folded column. */
export function wilayaNames(name: string): string[] {
  const id = wilayaId(name);
  if (id == null) return [fold(name)].filter(Boolean);
  return [...WILAYA_BY_NAME].filter(([, v]) => v === id).map(([n]) => n);
}
