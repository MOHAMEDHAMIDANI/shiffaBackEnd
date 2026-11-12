/**
 * Pure matching logic (plan step 08 §2), shared by the patient prescription
 * journey and the public availability search (step 10). No I/O here so it
 * can be unit-tested.
 */

export interface MatchItem {
  /** Stable key (prescription item id, or the typed name for free search) */
  key: string;
  medicationId: string | null;
  dci: string | null;
  name: string;
  qty: number;
  genericAllowed: boolean;
}

export interface CandidateProduct {
  productId: string | null;
  medicationId: string | null;
  name: string;
  dci: string | null;
  available: number;
  salePrice: number | null;
}

export type MatchKind = 'EXACT' | 'GENERIC' | 'NAME';

export interface ItemAvailability {
  key: string;
  covered: boolean;
  kind: MatchKind | null;
  productId: string | null;
  productName: string | null;
  available: number;
  unitPrice: number | null;
}

export interface PharmacyEvaluation {
  covered: string[];
  missing: string[];
  items: ItemAvailability[];
  /** Sum of unit price × qty over covered items; null when a price is unknown */
  estimatedTotal: number | null;
}

export function normalizeText(v: string | null | undefined): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** First significant word of a medication name ("Doliprane 1000mg cp" → "doliprane"). */
export function nameStem(v: string | null | undefined): string {
  const words = normalizeText(v).split(' ').filter((w) => w.length >= 3 && !/^\d/.test(w));
  return words[0] ?? '';
}

/**
 * Best product for one item. Priority: same catalogue medication, then
 * same DCI (only when generics are allowed, or the item has no catalogue id),
 * then same name stem. Within a level, the product that covers the quantity
 * and has the most stock wins.
 */
export function itemAvailability(item: MatchItem, products: CandidateProduct[]): ItemAvailability {
  const dci = normalizeText(item.dci);
  const stem = nameStem(item.name);
  const levels: Array<[MatchKind, CandidateProduct[]]> = [
    ['EXACT', item.medicationId ? products.filter((p) => p.medicationId === item.medicationId) : []],
    [
      'GENERIC',
      dci && (item.genericAllowed || !item.medicationId)
        ? products.filter((p) => normalizeText(p.dci) === dci && !(item.medicationId && p.medicationId === item.medicationId))
        : [],
    ],
    ['NAME', stem && !item.medicationId ? products.filter((p) => nameStem(p.name) === stem) : []],
  ];
  let fallback: ItemAvailability | null = null;
  for (const [kind, list] of levels) {
    if (!list.length) continue;
    const best = [...list].sort((a, b) => b.available - a.available)[0]!;
    const result: ItemAvailability = {
      key: item.key,
      covered: best.available >= item.qty,
      kind,
      productId: best.productId,
      productName: best.name,
      available: Math.max(0, best.available),
      unitPrice: best.salePrice,
    };
    if (result.covered) return result;
    if (!fallback || result.available > fallback.available) fallback = result;
  }
  return fallback ?? { key: item.key, covered: false, kind: null, productId: null, productName: null, available: 0, unitPrice: null };
}

export function evaluatePharmacy(items: MatchItem[], products: CandidateProduct[]): PharmacyEvaluation {
  const results = items.map((i) => itemAvailability(i, products));
  const covered = results.filter((r) => r.covered).map((r) => r.key);
  const missing = results.filter((r) => !r.covered).map((r) => r.key);
  let total: number | null = 0;
  for (const r of results) {
    if (!r.covered) continue;
    if (r.unitPrice === null || r.unitPrice === undefined || total === null) {
      total = null;
      continue;
    }
    const qty = items.find((i) => i.key === r.key)!.qty;
    total += Math.round(r.unitPrice * 100) * qty;
  }
  return { covered, missing, items: results, estimatedTotal: total === null ? null : total / 100 };
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export interface PairCandidate {
  id: string;
  lat: number;
  lng: number;
  distanceKm: number;
  covered: string[];
  estimatedTotal: number | null;
}

export interface PairSuggestion {
  pharmacyIds: [string, string];
  /** item key → pharmacy id */
  assignment: Record<string, string>;
  /** Shortest trip: origin → nearer pharmacy → the other one */
  tripKm: number;
}

/**
 * Best pairs of pharmacies that together cover every item, when no single
 * pharmacy does. Greedy over the candidates with the best coverage; each
 * pair is scored by the trip origin → nearer → farther.
 */
export function suggestPairs(allKeys: string[], candidates: PairCandidate[], limit = 3, pool = 15): PairSuggestion[] {
  const partial = candidates
    .filter((c) => c.covered.length > 0 && c.covered.length < allKeys.length)
    .sort((a, b) => b.covered.length - a.covered.length || a.distanceKm - b.distanceKm)
    .slice(0, pool);
  const pairs: PairSuggestion[] = [];
  const seen = new Set<string>();
  for (const a of partial) {
    const missing = allKeys.filter((k) => !a.covered.includes(k));
    for (const b of partial) {
      if (b.id === a.id) continue;
      if (!missing.every((k) => b.covered.includes(k))) continue;
      const id = [a.id, b.id].sort().join('|');
      if (seen.has(id)) continue;
      seen.add(id);
      const [near, far] = a.distanceKm <= b.distanceKm ? [a, b] : [b, a];
      const tripKm = near.distanceKm + haversineKm(near, far);
      // Items both cover go to the nearer pharmacy
      const assignment: Record<string, string> = {};
      for (const k of allKeys) assignment[k] = near.covered.includes(k) ? near.id : far.id;
      pairs.push({ pharmacyIds: [near.id, far.id], assignment, tripKm: Math.round(tripKm * 100) / 100 });
    }
  }
  return pairs.sort((x, y) => x.tripKm - y.tripKm).slice(0, limit);
}

/**
 * "Open now" from a branch's opening hours. Accepts "HH:mm[:ss]" times,
 * closing after midnight, and openDays as an array of day names/indexes
 * (any language prefix: "mon", "lundi", "1"…). Unknown formats → open.
 */
export function isOpenAt(
  hours: { openingTime?: string | null; closingTime?: string | null; openDays?: unknown },
  at: Date,
): boolean | null {
  const toMin = (t?: string | null) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  if (Array.isArray(hours.openDays) && hours.openDays.length) {
    const day = at.getDay();
    const names = [
      ['sun', 'dim', 'الأحد'],
      ['mon', 'lun', 'الإثنين'],
      ['tue', 'mar', 'الثلاثاء'],
      ['wed', 'mer', 'الأربعاء'],
      ['thu', 'jeu', 'الخميس'],
      ['fri', 'ven', 'الجمعة'],
      ['sat', 'sam', 'السبت'],
    ][day]!;
    const known = hours.openDays.some((d) => typeof d === 'number' || typeof d === 'string');
    if (known) {
      const open = hours.openDays.some((d) => {
        if (typeof d === 'number') return d === day;
        const s = String(d).toLowerCase().trim();
        return s === String(day) || names.some((n) => s.startsWith(n));
      });
      if (!open) return false;
    }
  }
  const open = toMin(hours.openingTime);
  const close = toMin(hours.closingTime);
  if (open === null || close === null) return null;
  const now = at.getHours() * 60 + at.getMinutes();
  if (open === close) return true; // 24h
  return open < close ? now >= open && now < close : now >= open || now < close;
}
