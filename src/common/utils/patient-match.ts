/**
 * Matching a patient typed at a desk (radiology reception, pharmacy counter)
 * against patients whose name / phone are encrypted in the database: the
 * caller narrows candidates in SQL, decrypts them, then filters with these.
 *
 *  - phone: last 9 digits (0555…, +213 555…, 00213 555… are the same number)
 *  - full name: every typed word must start a word of the patient's name,
 *    in any order, ignoring case, accents and Arabic letter variants.
 *    At least 2 words, so a single first name never lists strangers.
 */

export function phoneKey(v?: string | null): string {
  return String(v || '').replace(/\D/g, '').slice(-9);
}

export function nameTokens(v?: string | null): string[] {
  return String(v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // latin accents
    .replace(/[ً-ٰٟـ]/g, '') // arabic diacritics, tatweel
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A usable full-name query: 2+ words of 2+ letters. */
export function isFullNameQuery(v?: string | null): boolean {
  return nameTokens(v).filter((t) => t.length >= 2).length >= 2;
}

export function matchesFullName(query: string, firstName?: string | null, lastName?: string | null): boolean {
  const wanted = nameTokens(query).filter((t) => t.length >= 2);
  if (wanted.length < 2) return false;
  const have = nameTokens(`${firstName || ''} ${lastName || ''}`);
  return wanted.every((w) => have.some((h) => h.startsWith(w)));
}

export function matchesPhone(query: string, phone?: string | null): boolean {
  const q = phoneKey(query);
  return q.length >= 8 && phoneKey(phone) === q;
}
