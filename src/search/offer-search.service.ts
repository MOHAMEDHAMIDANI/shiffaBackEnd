import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { haversineKm } from 'src/pharmacy/matching/matching-math';
import { facilityPagePath } from 'src/common/utils/facility-page';

/** Accent / case folding usable in SQL (same as the radiology center search). */
const FOLD = (expr: string) =>
  `translate(lower(coalesce(${expr}, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')`;

export interface OfferQuery {
  q?: string;
  wilaya?: string;
  latitude?: number;
  longitude?: number;
}

/**
 * One search box, by facility type: a lab is found by its name OR by a test / panel it offers
 * (with the price); an imaging center by its name OR an exam it does (with the price).
 */
@Injectable()
export class OfferSearchService {
  constructor(private readonly dataSource: DataSource) {}

  private origin(q: OfferQuery) {
    const lat = Number(q.latitude);
    const lng = Number(q.longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
  }

  /** Active facilities of a type (main branch), optionally limited to a wilaya. */
  private async facilities(type: 'LABORATORY' | 'RADIOLOGY', ids: string[] | null, wilaya?: string) {
    return this.dataSource.query(
      `SELECT DISTINCT ON (c.id) c.id AS "clinicId", c.name,
              -- An internal department has no public address of its own: its parent's is used in the URL.
              CASE WHEN c.subdomain LIKE 'internal-%' THEN pc.subdomain ELSE c.subdomain END AS subdomain,
              pc.id AS "parentId", pc.name AS "parentName", c."logoImageUrl" AS "logoImageUrl",
              b.id AS "branchId", b.address, b.commune, b.wilaya, b.latitude, b.longitude
         FROM clinic c JOIN clinic_branch b ON b.clinic_id = c.id AND COALESCE(b."isActive", true)
         LEFT JOIN clinic pc ON pc.id = c.parent_clinic_id
        WHERE c.facility_type::text = $1 AND c."isActive" AND COALESCE(c.status::text, 'ACTIVE') = 'ACTIVE'
          AND ($2::uuid[] IS NULL OR c.id = ANY($2))
          AND ($3 = '' OR ${FOLD('b.wilaya')} LIKE '%' || ${FOLD('$3')} || '%')
        ORDER BY c.id, b."isMainBranch" DESC
        LIMIT 200`,
      [type, ids, (wilaya ?? '').trim()],
    );
  }

  private finish(rows: any[], matches: Map<string, any[]>, q: OfferQuery) {
    const o = this.origin(q);
    return rows
      .map((r) => ({
        ...r,
        pagePath: facilityPagePath({ clinicId: r.clinicId, branchId: r.branchId, subdomain: r.subdomain, parentClinicId: r.parentId, parentSubdomain: r.subdomain }),
        distanceKm: o && r.latitude != null ? Math.round(haversineKm(o, { lat: Number(r.latitude), lng: Number(r.longitude) }) * 10) / 10 : null,
        matches: matches.get(r.clinicId) ?? [],
      }))
      .sort((a, b) => (b.matches.length - a.matches.length) || ((a.distanceKm ?? 9e9) - (b.distanceKm ?? 9e9)))
      .slice(0, 60);
  }

  async labs(q: OfferQuery) {
    const text = (q.q ?? '').trim().slice(0, 80);
    if (!text) return this.finish(await this.facilities('LABORATORY', null, q.wilaya), new Map(), q);
    // Tests / panels offered (active catalog lines) matching the text, by code, name or synonym.
    const offers: any[] = await this.dataSource.query(
      `SELECT ci.clinic_id AS "clinicId", COALESCE(p.code, t.code) AS code,
              COALESCE(p.name_fr, t.name_fr) AS "nameFr", COALESCE(p.name_en, t.name_en) AS "nameEn",
              COALESCE(p.name_ar, t.name_ar) AS "nameAr", ci.price::float AS price, (p.id IS NOT NULL) AS panel
         FROM lab_catalog_item ci
         LEFT JOIN lab_panel p ON p.id = ci.panel_id
         LEFT JOIN lab_test t ON t.id = ci.test_id
        WHERE ci.active AND (
              ${FOLD('COALESCE(p.name_fr, t.name_fr)')} LIKE '%' || ${FOLD('$1')} || '%'
           OR ${FOLD('COALESCE(p.name_ar, t.name_ar)')} LIKE '%' || ${FOLD('$1')} || '%'
           OR lower(COALESCE(p.code, t.code)) = lower($1)
           OR EXISTS (SELECT 1 FROM unnest(COALESCE(p.synonyms, t.synonyms)) s WHERE ${FOLD('s')} LIKE '%' || ${FOLD('$1')} || '%'))
        LIMIT 1000`,
      [text],
    );
    const matches = new Map<string, any[]>();
    for (const o of offers) matches.set(o.clinicId, [...(matches.get(o.clinicId) ?? []), o].slice(0, 6));
    const byName: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM clinic WHERE facility_type::text = 'LABORATORY' AND ${FOLD('name')} LIKE '%' || ${FOLD('$1')} || '%' LIMIT 50`,
      [text],
    );
    const ids = [...new Set([...matches.keys(), ...byName.map((x) => x.id)])];
    if (!ids.length) return [];
    return this.finish(await this.facilities('LABORATORY', ids, q.wilaya), matches, q);
  }

  async radiology(q: OfferQuery) {
    const text = (q.q ?? '').trim().slice(0, 80);
    if (!text) return this.finish(await this.facilities('RADIOLOGY', null, q.wilaya), new Map(), q);
    // Exams (name, body region or modality words such as "IRM", "scanner", "echo").
    const modality = this.modalityOf(text);
    const exams: any[] = await this.dataSource.query(
      `SELECT clinic_id AS "clinicId", id, name, modality::text AS modality, body_region AS "bodyRegion",
              price::float AS price, online_bookable AS "onlineBookable"
         FROM radiology_exam
        WHERE is_active AND (
              ${FOLD('name')} LIKE '%' || ${FOLD('$1')} || '%'
           OR ${FOLD('body_region')} LIKE '%' || ${FOLD('$1')} || '%'
           OR ($2::text IS NOT NULL AND modality::text = $2))
        LIMIT 1000`,
      [text, modality],
    );
    const matches = new Map<string, any[]>();
    for (const e of exams) matches.set(e.clinicId, [...(matches.get(e.clinicId) ?? []), e].slice(0, 6));
    const byName: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM clinic WHERE facility_type::text = 'RADIOLOGY' AND ${FOLD('name')} LIKE '%' || ${FOLD('$1')} || '%' LIMIT 50`,
      [text],
    );
    const ids = [...new Set([...matches.keys(), ...byName.map((x) => x.id)])];
    if (!ids.length) return [];
    return this.finish(await this.facilities('RADIOLOGY', ids, q.wilaya), matches, q);
  }

  /** Public catalog of one lab (its landing page): tests / panels offered with price. */
  async labCatalog(clinicId: string) {
    const [lab] = await this.dataSource.query(
      `SELECT id, COALESCE((facility_config->>'homeSampling')::boolean, false) AS "homeSampling"
         FROM clinic WHERE id = $1 AND facility_type::text = 'LABORATORY' AND "isActive"`,
      [clinicId],
    );
    if (!lab) return { items: [], homeSampling: false };
    const items = await this.dataSource.query(
      `SELECT ci.id, COALESCE(p.code, t.code) AS code, COALESCE(p.section, t.section) AS section,
              COALESCE(p.name_fr, t.name_fr) AS "nameFr", COALESCE(p.name_en, t.name_en) AS "nameEn",
              COALESCE(p.name_ar, t.name_ar) AS "nameAr", ci.price::float AS price,
              COALESCE(ci.tat_hours, t.tat_hours) AS "tatHours", COALESCE(t.fasting, false) AS fasting,
              (p.id IS NOT NULL) AS panel, COALESCE(array_length(p.test_codes, 1), 0) AS "testCount"
         FROM lab_catalog_item ci
         LEFT JOIN lab_panel p ON p.id = ci.panel_id
         LEFT JOIN lab_test t ON t.id = ci.test_id
        WHERE ci.clinic_id = $1 AND ci.active
        ORDER BY 2, 4`,
      [clinicId],
    );
    return { items, homeSampling: !!lab.homeSampling };
  }

  /** Everyday words for a modality (fr / ar / en). */
  private modalityOf(text: string): string | null {
    const t = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    if (/(irm|mri|رنين)/.test(t)) return 'MRI';
    if (/(scanner|scan|tdm|ct\b|سكانير)/.test(t)) return 'CT';
    if (/(echo|ultra|إيكو|ايكو)/.test(t)) return 'ULTRASOUND';
    if (/(mammo|ماموغراف)/.test(t)) return 'MAMMOGRAPHY';
    if (/(radio|xray|x-ray|أشعة)/.test(t)) return 'XRAY';
    return null;
  }
}
