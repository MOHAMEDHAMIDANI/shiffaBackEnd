import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AvailabilityService } from 'src/working_hours/availability.service';
import { facilityPagePath, facilityBasePath } from 'src/common/utils/facility-page';
import { isOpenNow } from 'src/common/utils/open-now';
import {
  getSpecialty,
  matchSpecialtyKeys,
  resolveSpecialty,
  specialtyWithChildren,
} from 'src/specialty/catalog/specialty-catalog.service';
import wilayas from 'src/common/wilayas';
import { fold, tokens, wilayaId } from './directory.text';
import { DirectoryHit, DirectoryOffer, DirectoryRow, DirectoryType, inWilaya, matchDirectory, scoreRow } from './directory.match';
import type { DirectorySearchDto } from './directory.dto';

/** Everyday words for each kind of facility / imaging exam, so "labo", "IRM" or "صيدلية" work. */
const KIND_WORDS: Record<DirectoryType, string> = {
  DOCTOR: 'dr docteur doctor medecin طبيب',
  CLINIC: 'clinique cabinet clinic عيادة',
  HOSPITAL: 'hopital hospital chu مستشفى',
  LABORATORY: 'laboratoire labo laboratory analyses analyse sang مخبر مختبر تحاليل',
  RADIOLOGY: 'radiologie imagerie radiology imaging أشعة',
  PHARMACY: 'pharmacie pharmacy medicament صيدلية',
};
const MODALITY_WORDS: Record<string, string> = {
  XRAY: 'radio radiographie x ray أشعة',
  CT: 'scanner scan tdm ct سكانير',
  MRI: 'irm mri رنين',
  ULTRASOUND: 'echographie echo ultrasound إيكو',
  MAMMOGRAPHY: 'mammographie mammo ماموغرافيا',
  DEXA: 'densitometrie osteodensitometrie dexa dmo',
};

const PAGE_SIZE = 20;
const REFRESH_MS = 60_000;

/**
 * The public directory: every facility and doctor a patient can find, kept in memory and
 * refreshed each minute, so suggestions answer at every letter without loading the database.
 */
@Injectable()
export class DirectoryService {
  private rows: DirectoryRow[] = [];
  private loadedAt = 0;
  private loading: Promise<DirectoryRow[]> | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly availability: AvailabilityService,
  ) {}

  /** Everything a patient can find (one minute old at most). */
  async directory(): Promise<DirectoryRow[]> {
    if (this.rows.length && Date.now() - this.loadedAt < REFRESH_MS) return this.rows;
    this.loading ??= this.load()
      .then((rows) => {
        this.rows = rows;
        this.loadedAt = Date.now();
        return rows;
      })
      .finally(() => (this.loading = null));
    return this.loading;
  }

  private async load(): Promise<DirectoryRow[]> {
    const [branches, doctors, tests, exams] = await Promise.all([
      this.dataSource.query(
        `SELECT b.id AS "branchId", c.id AS "clinicId", c.name, c.facility_type::text AS type, c.type::text AS "clinicType", c.subdomain,
                c.parent_clinic_id AS "parentId", p.name AS "parentName", p.subdomain AS "parentSubdomain",
                p.facility_type::text AS "parentType", c."isVerified" OR COALESCE(p."isVerified", false) AS "isVerified",
                COALESCE(b."logoImageUrl", c."logoImageUrl", b."bannerImageUrl", c."bannerImageUrl") AS image,
                -- a department created without its own address is where its parent is
                COALESCE(NULLIF(NULLIF(b.address, 'Internal Department'), ''), pb.address) AS address,
                COALESCE(NULLIF(b.commune, ''), pb.commune) AS commune, COALESCE(NULLIF(b.wilaya, ''), pb.wilaya) AS wilaya,
                CASE WHEN NULLIF(b.wilaya, '') IS NULL AND pb.id IS NOT NULL THEN pb.latitude ELSE b.latitude END AS latitude,
                CASE WHEN NULLIF(b.wilaya, '') IS NULL AND pb.id IS NOT NULL THEN pb.longitude ELSE b.longitude END AS longitude,
                COALESCE(NULLIF(b."phoneNumber", ''), pb."phoneNumber") AS phone,
                b.rating, b."ratingCount", b."openingTime", b."closingTime", b."openDays", b."openState", b."openStatus",
                (b."appointmentPreferences"->>'onlineBookingEnabled') AS "bookingFlag",
                (b."appointmentPreferences"->>'bookingMode') AS "bookingMode",
                EXISTS (SELECT 1 FROM lab_hours h WHERE h.clinic_id = c.id) AS "labHours",
                EXISTS (SELECT 1 FROM radiology_exam_schedule s WHERE s.clinic_id = c.id) AS "examHours"
           FROM clinic_branch b
           JOIN clinic c ON c.id = b.clinic_id
           LEFT JOIN clinic p ON p.id = c.parent_clinic_id
           LEFT JOIN LATERAL (
             SELECT x.* FROM clinic_branch x WHERE x.clinic_id = p.id AND x."isActive"
              ORDER BY (x.id = c.parent_branch_id) DESC NULLS LAST, x."isMainBranch" DESC LIMIT 1
           ) pb ON true
          WHERE b."isActive" AND b.closed_at IS NULL AND c."isActive" AND c.deleted_at IS NULL AND c.closed_at IS NULL
            AND c.status = 'ACTIVE'
            AND (p.id IS NULL OR (p."isActive" AND p.deleted_at IS NULL AND p.closed_at IS NULL AND p.status = 'ACTIVE'))`,
      ),
      this.dataSource.query(
        `SELECT d.id, a.branch_id AS "branchId", TRIM(CONCAT(u."firstName", ' ', u."lastName")) AS name,
                d.specialization, d."subSpecializations", d.rating, d."ratingCount", d."isVerified",
                COALESCE(d."profileImageUrl", u."profileImageUrl") AS image, a.booking_mode AS "bookingMode"
           FROM doctor d
           JOIN "user" u ON u.id = d.user_id AND u."isActive"
           JOIN doctor_branch_associations a ON a.doctor_id = d.id AND a."isActive"
          WHERE d."isAvailable"`,
      ),
      this.dataSource.query(
        `SELECT ci.clinic_id AS "clinicId", COALESCE(p.name_fr, t.name_fr) AS "nameFr", COALESCE(p.name_en, t.name_en) AS "nameEn",
                COALESCE(p.name_ar, t.name_ar) AS "nameAr", COALESCE(p.code, t.code) AS code,
                COALESCE(p.synonyms, t.synonyms) AS synonyms, ci.price::float AS price
           FROM lab_catalog_item ci
           LEFT JOIN lab_panel p ON p.id = ci.panel_id
           LEFT JOIN lab_test t ON t.id = ci.test_id
          WHERE ci.active AND COALESCE(p.name_fr, t.name_fr) IS NOT NULL`,
      ),
      this.dataSource.query(
        `SELECT clinic_id AS "clinicId", name AS "nameFr", modality, body_region AS region, price::float AS price, online_bookable AS online
           FROM radiology_exam WHERE is_active ORDER BY name`,
      ),
    ]);

    const offers = new Map<string, DirectoryOffer[]>();
    const add = (clinicId: string, o: any, words: unknown[]) => {
      const list = offers.get(clinicId) ?? [];
      list.push({ nameFr: o.nameFr, nameEn: o.nameEn ?? null, nameAr: o.nameAr ?? null, price: o.price || null, text: fold(words.join(' ')) });
      offers.set(clinicId, list);
    };
    for (const o of tests) add(o.clinicId, o, [o.nameFr, o.nameEn, o.nameAr, o.code, ...(o.synonyms ?? [])]);
    const onlineExams = new Set<string>();
    for (const o of exams) {
      add(o.clinicId, o, [o.nameFr, o.region, MODALITY_WORDS[o.modality] ?? '']);
      if (o.online) onlineExams.add(o.clinicId);
    }

    const closed = await this.availability.closedFacilities([...new Set<string>(branches.map((b: any) => b.clinicId))]);
    const out: DirectoryRow[] = [];
    const byBranch = new Map<string, { row: DirectoryRow; raw: any }>();
    for (const b of branches) {
      if (closed.get(b.clinicId) === null) continue; // suspended
      const pagePath = facilityPagePath({
        clinicId: b.clinicId, branchId: b.branchId, subdomain: b.subdomain,
        parentClinicId: b.parentId, parentSubdomain: b.parentSubdomain,
      });
      if (!pagePath) continue;
      const type = b.type as DirectoryType;
      const inHospital = type === 'HOSPITAL' || b.parentType === 'HOSPITAL';
      const w = wilayas.find((x) => x.id === wilayaId(b.wilaya));
      const list = offers.get(b.clinicId) ?? [];
      const bookable =
        !inHospital &&
        (type === 'CLINIC' ? b.bookingFlag !== 'false' && b.bookingMode !== 'QUEUE'
          : type === 'LABORATORY' ? b.labHours && list.length > 0
            : type === 'RADIOLOGY' ? b.examHours && onlineExams.has(b.clinicId)
              : false);
      const row: DirectoryRow = {
        id: b.branchId, type, clinicType: b.clinicType ?? null, name: String(b.name).trim(), clinicId: b.clinicId, branchId: b.branchId, clinicName: b.name,
        parentName: b.parentName ?? null, isDepartment: !!b.parentId, pagePath, image: b.image ?? null,
        isVerified: !!b.isVerified, rating: Number(b.rating) || 0, ratingCount: Number(b.ratingCount) || 0,
        address: b.address ?? null, commune: b.commune ?? null, wilaya: b.wilaya ?? null,
        latitude: b.latitude != null ? Number(b.latitude) : null, longitude: b.longitude != null ? Number(b.longitude) : null,
        phone: b.phone ?? null, openingTime: b.openingTime, closingTime: b.closingTime, openDays: b.openDays ?? null,
        openState: b.openState !== false && b.openStatus !== false, closedUntil: closed.get(b.clinicId) ?? null,
        onlineBooking: bookable, specialties: [], offers: list,
        text: {
          name: fold(b.name), specialty: '', clinic: fold(b.parentName),
          place: fold([b.address, b.commune, b.wilaya, w?.name, w?.ar_name].join(' ')), kind: fold(KIND_WORDS[type]),
        },
      };
      out.push(row);
      byBranch.set(b.branchId, { row, raw: b });
    }

    for (const d of doctors) {
      const at = byBranch.get(d.branchId);
      // Radiologists and biologists are not booked as doctors.
      if (!at || !['CLINIC', 'HOSPITAL'].includes(at.row.type) || !d.name) continue;
      const place = at.row;
      const keys = [...new Set([d.specialization, ...(d.subSpecializations ?? [])].map((s) => resolveSpecialty(s)).filter((s): s is string => !!s))];
      for (const k of keys) if (!place.specialties.includes(k)) place.specialties.push(k);
      const base = facilityBasePath(at.raw.subdomain);
      if (!base) continue;
      out.push({
        ...place, id: d.id, type: 'DOCTOR', name: d.name, pagePath: `${base}/branches/Doctors/${d.id}`,
        image: d.image ?? null, isVerified: !!d.isVerified, rating: Number(d.rating) || 0, ratingCount: Number(d.ratingCount) || 0,
        onlineBooking: place.type === 'CLINIC' && at.raw.bookingFlag !== 'false' && (d.bookingMode ?? at.raw.bookingMode) !== 'QUEUE',
        specialties: keys, offers: [], isDepartment: false,
        text: { name: fold(d.name), specialty: this.specialtyText(keys, d.specialization), clinic: place.text.name, place: place.text.place, kind: fold(KIND_WORDS.DOCTOR) },
      });
    }
    for (const r of out) if (r.type !== 'DOCTOR' && r.specialties.length) r.text.specialty = this.specialtyText(r.specialties);
    return out;
  }

  private specialtyText(keys: string[], raw?: string) {
    return fold(
      [raw, ...keys.flatMap((k) => {
        const s = getSpecialty(k);
        return s ? [...Object.values(s.label), ...Object.values(s.practitioner), ...s.aliases] : [];
      })].join(' '),
    );
  }

  private isOpen = (r: DirectoryRow) => !r.closedUntil && isOpenNow(r);

  private view(h: DirectoryHit) {
    const { text, offers, openState, ...r } = h.row;
    return {
      ...r,
      openNow: this.isOpen(h.row),
      distanceKm: h.distanceKm,
      offers: h.offers.map(({ text: _t, ...o }) => o),
      offerCount: offers.length,
    };
  }

  private specialtyKeys(raw?: string): string[] | null {
    if (!raw?.trim()) return null;
    const key = resolveSpecialty(raw);
    return key ? specialtyWithChildren(key) : [];
  }

  /** Results page: every kind together, best first, with the count of each kind. */
  async results(dto: DirectorySearchDto) {
    const rows = await this.directory();
    const limit = dto.limit ?? PAGE_SIZE;
    const page = dto.page ?? 1;
    const query = { ...dto, specialties: this.specialtyKeys(dto.specialty) };
    const res = matchDirectory(rows, query, this.isOpen);
    const total = res.hits.length;
    const geo = Number.isFinite(dto.latitude) && Number.isFinite(dto.longitude);
    return {
      items: res.hits.slice((page - 1) * limit, page * limit).map((h) => this.view(h)),
      total, page, pageSize: limit,
      counts: { ALL: res.all, ...res.counts },
      // Pins of the whole result, not only of this page
      points: res.hits
        .filter((h) => h.row.latitude != null && h.row.longitude != null)
        .slice(0, 300)
        .map(({ row: r, distanceKm }) => ({
          id: r.id, type: r.type, name: r.name, parentName: r.parentName, pagePath: r.pagePath, image: r.image,
          address: r.address, commune: r.commune, wilaya: r.wilaya, latitude: r.latitude, longitude: r.longitude, distanceKm,
          // What the card of a pin shows
          clinicType: r.clinicType, clinicId: r.clinicId, clinicName: r.clinicName, specialties: r.specialties.slice(0, 1), isVerified: r.isVerified,
          rating: r.rating, ratingCount: r.ratingCount, openingTime: r.openingTime, closingTime: r.closingTime, closedUntil: r.closedUntil,
          openNow: this.isOpen(r), onlineBooking: r.onlineBooking, offerCount: r.offers.length,
        })),
      // Nothing found: what would help, so the page is never a dead end
      help: total ? null : {
        otherTypes: res.all,
        everywhere: dto.wilaya || (geo && dto.radiusKm)
          ? matchDirectory(rows, { ...query, wilaya: undefined, radiusKm: undefined }, this.isOpen).hits.length : 0,
        withoutFilters: dto.openNow || dto.booking
          ? matchDirectory(rows, { ...query, openNow: false, booking: false }, this.isOpen).hits.length : 0,
        inPlace: dto.q || dto.specialty
          ? matchDirectory(rows, { wilaya: dto.wilaya, latitude: dto.latitude, longitude: dto.longitude, radiusKm: dto.radiusKm, type: dto.type }, this.isOpen)
              .hits.slice(0, 4).map((h) => this.view(h)) : [],
      },
    };
  }

  /** Short grouped answers while the patient types. The chosen wilaya comes first. */
  async suggest(q: string, wilaya?: string) {
    const words = tokens(q);
    const empty = { types: [], specialties: [], doctors: [], facilities: [], offers: [], medicines: [] };
    if (fold(q).length < 2) return empty;
    const rows = await this.directory();

    const keys = new Map<string, number>();
    for (const k of matchSpecialtyKeys(q)) {
      const family = specialtyWithChildren(k);
      const n = new Set(rows.filter((r) => r.type === 'DOCTOR' && r.specialties.some((s) => family.includes(s))).map((r) => r.id)).size;
      if (n) keys.set(k, n);
    }
    // By name only: a specialty or a city has its own way in.
    const named = rows
      .map((row) => ({ row, s: scoreRow({ ...row, offers: [], text: { ...row.text, specialty: '', kind: '' } }, words) }))
      .filter((x) => x.s && words.some((w) => ` ${x.row.text.name}`.includes(w.length >= 4 ? w : ` ${w}`)))
      .sort((a, b) => Number(inWilaya(b.row, wilaya)) - Number(inWilaya(a.row, wilaya)) || b.s!.score - a.s!.score || a.row.name.localeCompare(b.row.name, 'fr'));
    const pick = (list: DirectoryRow[], key: (r: DirectoryRow) => string, max: number) => {
      const seen = new Map<string, DirectoryRow>();
      for (const r of list) if (!seen.has(key(r))) seen.set(key(r), r);
      return [...seen.values()].slice(0, max);
    };
    const names = named.map((x) => x.row);
    const brief = (r: DirectoryRow) => ({
      id: r.id, type: r.type, name: r.name, parentName: r.parentName, clinicName: r.clinicName, specialties: r.specialties.slice(0, 1),
      commune: r.commune, wilaya: r.wilaya, image: r.image, pagePath: r.pagePath,
    });

    const offers = new Map<string, DirectoryOffer & { type: DirectoryType; places: Set<string> }>();
    for (const r of rows)
      for (const o of r.offers) {
        if (!words.every((w) => hasOffer(o, w))) continue;
        const id = `${r.type}:${fold(o.nameFr)}`;
        const cur = offers.get(id) ?? { ...o, type: r.type, places: new Set<string>() };
        cur.places.add(r.clinicId);
        offers.set(id, cur);
      }

    // "labo", "pharmacie", "مخبر": every facility of that kind
    const present = new Set(rows.map((r) => r.type));
    const types = fold(q).length < 3 ? [] : (Object.keys(KIND_WORDS) as DirectoryType[]).filter(
      (t) => t !== 'DOCTOR' && present.has(t) && words.every((w) => ` ${fold(KIND_WORDS[t])}`.includes(` ${w}`)),
    );

    return {
      types,
      specialties: [...keys].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, count]) => ({ key, label: getSpecialty(key)!.label, count })),
      doctors: pick(names.filter((r) => r.type === 'DOCTOR'), (r) => r.id, 4).map(brief),
      facilities: pick(names.filter((r) => r.type !== 'DOCTOR'), (r) => `${r.clinicId}`, 5).map(brief),
      offers: [...offers.values()]
        .sort((a, b) => Number(fold(b.nameFr).startsWith(words[0])) - Number(fold(a.nameFr).startsWith(words[0])) || b.places.size - a.places.size)
        .slice(0, 4)
        .map((o) => ({ type: o.type, nameFr: o.nameFr, nameEn: o.nameEn, nameAr: o.nameAr, places: o.places.size })),
      medicines: await this.medicines(q),
    };
  }

  /** Medicines of the national list, by brand first then DCI. */
  private async medicines(q: string): Promise<Array<{ name: string; dci: string | null }>> {
    const term = q.trim();
    if (term.length < 3) return [];
    const like = `${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.dataSource.query(
      `SELECT nom_de_marque AS name, MIN(dci) AS dci FROM medication_catalog
        WHERE "isActive" = true AND (nom_de_marque ILIKE $1 OR dci ILIKE $1)
        GROUP BY nom_de_marque ORDER BY MIN(CASE WHEN nom_de_marque ILIKE $1 THEN 0 ELSE 1 END), nom_de_marque LIMIT 3`,
      [like],
    );
  }

  private statsCache: { at: number; value: any } | null = null;

  /** Real numbers for the home page: what can be found today. */
  async stats() {
    if (this.statsCache && Date.now() - this.statsCache.at < 3_600_000) return this.statsCache.value;
    const rows = await this.directory();
    const n = (types: DirectoryType[], key: (r: DirectoryRow) => unknown = (r) => r.clinicId) =>
      new Set(rows.filter((r) => types.includes(r.type)).map(key)).size;
    const value = {
      doctors: n(['DOCTOR'], (r) => r.id),
      clinics: n(['CLINIC']),
      hospitals: n(['HOSPITAL']),
      pharmacies: n(['PHARMACY']),
      laboratories: n(['LABORATORY']),
      radiology: n(['RADIOLOGY']),
      wilayas: new Set(rows.map((r) => wilayaId(r.wilaya)).filter((x) => x != null)).size,
    };
    this.statsCache = { at: Date.now(), value };
    return value;
  }
}

const hasOffer = (o: DirectoryOffer, w: string) => (w.length >= 4 ? o.text.includes(w) : ` ${o.text}`.includes(` ${w}`));
