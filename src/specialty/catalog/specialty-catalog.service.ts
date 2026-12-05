import { Injectable } from '@nestjs/common';
import {
  SPECIALTIES,
  SPECIALTY_GROUP_LABELS,
  SpecialtyDef,
  SpecialtyModuleKey,
} from './specialties.data';

export type Lang = 'fr' | 'en' | 'ar';

/** Lower-case, strip accents and punctuation, collapse spaces. */
export function normalizeSpecialtyText(raw: string): string {
  return String(raw)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-'’.,()/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BY_KEY = new Map<string, SpecialtyDef>(SPECIALTIES.map((s) => [s.key, s]));

/** normalized text → key, built from keys, aliases and every label. */
const LOOKUP: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const add = (text: string, key: string) => {
    const n = normalizeSpecialtyText(text);
    if (n && !m.has(n)) m.set(n, key);
  };
  // Keys and labels first so they win over aliases on collision.
  for (const s of SPECIALTIES) add(s.key, s.key);
  for (const s of SPECIALTIES) {
    for (const l of [s.label, s.practitioner]) {
      add(l.fr, s.key);
      add(l.en, s.key);
      add(l.ar, s.key);
    }
  }
  for (const s of SPECIALTIES) for (const a of s.aliases) add(a, s.key);
  return m;
})();

/**
 * Map any stored specialty text (a key, a legacy enum value, French/English/
 * Arabic label, a common alias) to a catalog key. Returns null when unknown.
 */
export function resolveSpecialty(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (BY_KEY.has(s)) return s;
  return LOOKUP.get(normalizeSpecialtyText(s)) ?? null;
}

export function getSpecialty(raw: string | null | undefined): SpecialtyDef | null {
  const key = resolveSpecialty(raw);
  return key ? BY_KEY.get(key) ?? null : null;
}

/** Label in a language; falls back to the raw text for unknown values. */
export function specialtyLabel(raw: string | null | undefined, lang: Lang = 'fr'): string {
  const d = getSpecialty(raw);
  return d ? d.label[lang] : (raw ?? '').toString();
}

/** Practitioner title ("Cardiologue"); falls back to the raw text. */
export function specialtyPractitioner(raw: string | null | undefined, lang: Lang = 'fr'): string {
  const d = getSpecialty(raw);
  return d ? d.practitioner[lang] : (raw ?? '').toString();
}

/** The key plus every sub-specialty key (for search: DENTAL → ORTHODONTICS…). */
export function specialtyWithChildren(key: string): string[] {
  return [key, ...SPECIALTIES.filter((s) => s.parent === key).map((s) => s.key)];
}

/**
 * Keys whose key, label or alias contains the text (for free-text search:
 * "pedia" → PEDIATRICS, PEDIATRIC_SURGERY…). Needs at least 3 characters.
 */
export function matchSpecialtyKeys(text: string | null | undefined): string[] {
  const n = normalizeSpecialtyText(text ?? '');
  if (n.length < 3) return [];
  const out = new Set<string>();
  for (const [t, key] of LOOKUP) if (t.includes(n)) out.add(key);
  return [...out];
}

/**
 * LOWER-cased stored values that mean this specialty: the key, its
 * sub-specialties and (until scripts/normalize-specialties.ts has run) their
 * legacy texts. Compare with `LOWER(column) IN (...)`.
 */
export function specialtyStoredValues(key: string): string[] {
  const keys = specialtyWithChildren(key);
  const legacy = SPECIALTIES.filter((s) => keys.includes(s.key)).flatMap((s) => [
    s.label.fr, s.label.en, s.label.ar,
    s.practitioner.fr, s.practitioner.en, s.practitioner.ar,
    ...s.aliases,
  ]);
  return Array.from(new Set([...keys, ...legacy].map((v) => v.toLowerCase())));
}

/** Modules of a specialty, merged with its parent's. */
export function specialtyModules(raw: string | null | undefined): SpecialtyModuleKey[] {
  const d = getSpecialty(raw);
  if (!d) return [];
  const parent = d.parent ? BY_KEY.get(d.parent) : undefined;
  return Array.from(new Set([...(parent?.modules ?? []), ...d.modules]));
}

@Injectable()
export class SpecialtyCatalogService {
  all(): SpecialtyDef[] {
    return SPECIALTIES;
  }

  get(raw: string | null | undefined): SpecialtyDef | null {
    return getSpecialty(raw);
  }

  resolve(raw: string | null | undefined): string | null {
    return resolveSpecialty(raw);
  }

  label(raw: string | null | undefined, lang: Lang = 'fr'): string {
    return specialtyLabel(raw, lang);
  }

  practitioner(raw: string | null | undefined, lang: Lang = 'fr'): string {
    return specialtyPractitioner(raw, lang);
  }

  withChildren(key: string): string[] {
    return specialtyWithChildren(key);
  }

  modules(raw: string | null | undefined): SpecialtyModuleKey[] {
    return specialtyModules(raw);
  }

  /** Payload of GET /specialty/catalog. */
  catalog() {
    return {
      version: CATALOG_VERSION,
      groups: SPECIALTY_GROUP_LABELS,
      specialties: SPECIALTIES.map((s) => ({
        key: s.key,
        group: s.group,
        parent: s.parent ?? null,
        label: s.label,
        practitioner: s.practitioner,
        aliases: s.aliases,
        modules: specialtyModules(s.key),
        icon: s.icon,
      })),
    };
  }
}

/** Bump when the catalog changes so clients refresh their cache. */
export const CATALOG_VERSION = '2026-12-05.1';
