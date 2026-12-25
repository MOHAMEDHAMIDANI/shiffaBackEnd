import { haversineKm } from 'src/pharmacy/matching/matching-math';
import { fold, hasWord, tokens, wilayaId } from './directory.text';

export type DirectoryType = 'DOCTOR' | 'CLINIC' | 'HOSPITAL' | 'LABORATORY' | 'RADIOLOGY' | 'PHARMACY';
export const DIRECTORY_TYPES: DirectoryType[] = ['DOCTOR', 'CLINIC', 'HOSPITAL', 'LABORATORY', 'RADIOLOGY', 'PHARMACY'];

/** A test, a panel or an exam a facility offers. */
export interface DirectoryOffer {
  nameFr: string;
  nameEn: string | null;
  nameAr: string | null;
  price: number | null;
  /** Folded words it is found by (names, code, synonyms, everyday modality words) */
  text: string;
}

/** One line of the public directory: a branch of a facility, or a doctor in one branch. */
export interface DirectoryRow {
  /** Doctor id, or branch id for a facility */
  id: string;
  type: DirectoryType;
  /** GENERAL, DENTAL, CARDIOLOGY…: picks the default photo */
  clinicType: string | null;
  name: string;
  clinicId: string;
  branchId: string;
  clinicName: string;
  parentName: string | null;
  isDepartment: boolean;
  pagePath: string;
  image: string | null;
  isVerified: boolean;
  rating: number;
  ratingCount: number;
  address: string | null;
  commune: string | null;
  wilaya: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  openingTime: string | null;
  closingTime: string | null;
  openDays: unknown;
  openState: boolean;
  /** Closed for a while (vacation): until when, 'unknown' when not said */
  closedUntil: string | null;
  onlineBooking: boolean;
  /** Doctor: own specialty. Clinic / hospital: specialties of the doctors there. */
  specialties: string[];
  offers: DirectoryOffer[];
  /** Folded search texts */
  text: { name: string; specialty: string; clinic: string; place: string; kind: string };
}

export interface DirectoryQuery {
  q?: string;
  specialties?: string[] | null;
  wilaya?: string;
  type?: DirectoryType;
  openNow?: boolean;
  booking?: boolean;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
}

export interface DirectoryHit {
  row: DirectoryRow;
  score: number;
  distanceKm: number | null;
  offers: DirectoryOffer[];
}

/** How well a line answers the words typed; null = it does not (every word must be found). */
export function scoreRow(row: DirectoryRow, words: string[]): { score: number; offers: DirectoryOffer[] } | null {
  if (!words.length) return { score: 0, offers: [] };
  let score = 0;
  const onlyInOffers: string[] = [];
  for (const w of words) {
    let best = 0;
    if (hasWord(row.text.name, w)) best = ` ${row.text.name}`.includes(` ${w}`) ? 10 : 6;
    if (best < 8 && hasWord(row.text.specialty, w)) best = row.type === 'DOCTOR' ? 8 : 5;
    if (best < 4 && hasWord(row.text.clinic, w)) best = 4;
    if (best < 3 && hasWord(row.text.place, w)) best = 3;
    if (best < 2 && hasWord(row.text.kind, w)) best = 2;
    if (!best) onlyInOffers.push(w);
    score += best;
  }
  if (!onlyInOffers.length) {
    // "glucose" may also be in the name: still show what is offered
    return { score, offers: row.offers.filter((o) => words.every((w) => hasWord(o.text, w))).slice(0, 3) };
  }
  const offers = row.offers.filter((o) => onlyInOffers.every((w) => hasWord(o.text, w)));
  if (!offers.length) return null;
  return { score: score + onlyInOffers.length * 7, offers: offers.slice(0, 3) };
}

export function inWilaya(row: Pick<DirectoryRow, 'wilaya' | 'text'>, wilaya?: string): boolean {
  if (!wilaya?.trim()) return true;
  const id = wilayaId(wilaya);
  if (id != null) return wilayaId(row.wilaya) === id;
  return row.text.place.includes(fold(wilaya));
}

/** Filters then best first. `isOpen` is given so the clock stays out of here. */
export function matchDirectory(rows: DirectoryRow[], q: DirectoryQuery, isOpen: (r: DirectoryRow) => boolean) {
  const words = tokens(q.q);
  const here =
    Number.isFinite(q.latitude) && Number.isFinite(q.longitude) ? { lat: q.latitude as number, lng: q.longitude as number } : null;
  const hits: DirectoryHit[] = [];
  for (const row of rows) {
    if (q.specialties && !row.specialties.some((s) => q.specialties!.includes(s))) continue;
    if (!inWilaya(row, q.wilaya)) continue;
    if (q.booking && !row.onlineBooking) continue;
    const distanceKm =
      here && row.latitude != null && row.longitude != null
        ? Math.round(haversineKm(here, { lat: row.latitude, lng: row.longitude }) * 10) / 10
        : null;
    if (here && q.radiusKm && (distanceKm == null || distanceKm > q.radiusKm)) continue;
    if (q.openNow && !isOpen(row)) continue;
    const s = scoreRow(row, words);
    if (s) hits.push({ row, distanceKm, ...s });
  }
  const byRank = (a: DirectoryHit, b: DirectoryHit) =>
    b.score - a.score ||
    (here ? (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) : 0) ||
    Number(b.row.onlineBooking) - Number(a.row.onlineBooking) ||
    Number(b.row.isVerified) - Number(a.row.isVerified) ||
    b.row.rating - a.row.rating ||
    a.row.name.localeCompare(b.row.name, 'fr') ||
    a.row.id.localeCompare(b.row.id);
  hits.sort(byRank);
  // A doctor who works in several places is listed once, at the best one.
  const seen = new Set<string>();
  const unique = hits.filter((h) => {
    if (h.row.type !== 'DOCTOR') return true;
    if (seen.has(h.row.id)) return false;
    seen.add(h.row.id);
    return true;
  });
  const counts = Object.fromEntries(DIRECTORY_TYPES.map((t) => [t, 0])) as Record<DirectoryType, number>;
  for (const h of unique) counts[h.row.type]++;
  return { counts, all: unique.length, hits: q.type ? unique.filter((h) => h.row.type === q.type) : unique };
}
