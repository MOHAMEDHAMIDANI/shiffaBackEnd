import { facilityPagePath, isInternalSubdomain } from 'src/common/utils/facility-page';
import { AvailabilityService } from 'src/working_hours/availability.service';
import { chifaLineSplit } from '../chifa/chifa-math';
import { PharmacyBranchStockEntity } from '../stock/entity/pharmacy-branch-stock.entity';
import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { FacilityType, stock_status } from 'src/common/enum/all.enum';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicMedicationStockEntity } from 'src/clinic_medication_stock/entity/clinic_medication_stock.entity';
import { PharmacyProductEntity, ProductStatus } from '../products/entity/pharmacy-product.entity';
import { PharmacySettingsEntity } from '../settings/pharmacy-settings.entity';
import { PatientFavoritePharmacyEntity } from '../rx-journey/entity/rx-journey.entity';
import {
  CandidateProduct,
  ItemAvailability,
  MatchItem,
  PairSuggestion,
  evaluatePharmacy,
  haversineKm,
  isOpenAt,
  nameStem,
  normalizeText,
  suggestPairs,
} from './matching-math';

export interface MatchOptions {
  origin: { lat: number; lng: number };
  radiusKm?: number;
  userId?: string | null;
  favouritesOnly?: boolean;
  /** Only pharmacies that deliver to the origin */
  deliveryOnly?: boolean;
  /** Only pharmacies that accept patient requests (prescription journey) */
  requestsOnly?: boolean;
  /** Only these pharmacies (e.g. the pharmacy's own public page), any distance */
  onlyClinicIds?: string[];
  limit?: number;
  /** No location: every pharmacy that stocks one of the items, any distance (distanceKm = null). */
  anywhere?: boolean;
}

export interface PharmacyResult {
  id: string;
  branchId: string;
  name: string;
  address: string | null;
  wilaya: string | null;
  commune: string | null;
  phone: string | null;
  logo: string | null;
  subdomain: string | null;
  /** Its public page (a pharmacy inside a clinic / hospital has its own, under the parent's address) */
  pagePath: string | null;
  /** The clinic / hospital this pharmacy is inside */
  parentName: string | null;
  lat: number;
  lng: number;
  distanceKm: number;
  isOpenNow: boolean | null;
  openingTime: string | null;
  closingTime: string | null;
  isFavourite: boolean;
  acceptsRequests: boolean;
  deliveryAvailable: boolean;
  deliveryFee: number | null;
  /** 'ledger' = real-time lots; 'legacy' = old clinic stock (pharmacy not migrated yet) */
  stockConfidence: 'ledger' | 'legacy';
  coverage: { covered: number; total: number };
  covered: string[];
  missing: string[];
  items: ItemAvailability[];
  /** Null when the pharmacy hides prices or a price is unknown */
  estimatedTotal: number | null;
  /**
   * What the patient would pay after the Chifa share (CNAS/CASNOS), when the
   * signed-in patient is registered as insured at this pharmacy; else null.
   */
  estimatedPatientShare: number | null;
}

export interface MatchResult {
  origin: { lat: number; lng: number };
  radiusKm: number;
  fullMatches: PharmacyResult[];
  pairSuggestions: Array<PairSuggestion & { pharmacies: [PharmacyResult, PharmacyResult] }>;
  partialMatches: PharmacyResult[];
}

const DEFAULT_RADIUS = 15;

const MAX_RADIUS = 50;
const MAX_CANDIDATES = 30;

/**
 * Finds pharmacies that can serve a list of medications (plan step 08 §2).
 * Used by the patient prescription journey and the public availability search.
 */
@Injectable()
export class PharmacyMatchingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly availability: AvailabilityService,
  ) {}

  async match(items: MatchItem[], opts: MatchOptions): Promise<MatchResult> {
    if (!items.length) throw new BadRequestException('No medication to look for');
    if (opts.anywhere) {
      const stocking = await this.clinicsStocking(items);
      if (!stocking.length) return { origin: opts.origin, radiusKm: 0, fullMatches: [], pairSuggestions: [], partialMatches: [] };
      const res = await this.match(items, { ...opts, anywhere: false, origin: { lat: 0, lng: 0 }, onlyClinicIds: stocking, noGeo: true } as any);
      for (const r of [...res.fullMatches, ...res.partialMatches]) (r as any).distanceKm = null;
      for (const p of res.pairSuggestions as any[]) if (p && 'distanceKm' in p) p.distanceKm = null;
      return res;
    }
    const noGeo = !!(opts as any).noGeo;
    const { lat, lng } = opts.origin;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new BadRequestException({ code: 'LOCATION_REQUIRED', message: 'A valid location is required' });
    }
    const radiusKm = Math.min(Math.max(opts.radiusKm ?? DEFAULT_RADIUS, 1), MAX_RADIUS);
    const favourites = opts.userId
      ? new Set(
          (await this.dataSource.getRepository(PatientFavoritePharmacyEntity).find({ where: { userId: opts.userId } })).map((f) => f.clinicId),
        )
      : new Set<string>();
    if (opts.favouritesOnly && !favourites.size) return { origin: opts.origin, radiusKm, fullMatches: [], pairSuggestions: [], partialMatches: [] };

    // 1. Candidate pharmacies: nearest branch per pharmacy inside the radius (favourites: any distance up to 200 km)
    const anyDistance = opts.favouritesOnly || !!opts.onlyClinicIds?.length;
    const scope = opts.onlyClinicIds?.length ? opts.onlyClinicIds : opts.favouritesOnly ? [...favourites] : null;
    const branches = await this.candidateBranches(noGeo ? null : opts.origin, anyDistance ? 200 : radiusKm, scope);
    const nearest = new Map<string, { branch: ClinicBranchEntity; distanceKm: number }>();
    for (const branch of branches) {
      // Without a location every branch counts as "here" (the main branch wins).
      const distanceKm = noGeo ? (branch.isMainBranch ? 0 : 0.001) : haversineKm(opts.origin, { lat: branch.latitude, lng: branch.longitude });
      if (!noGeo && distanceKm > (anyDistance ? 200 : radiusKm)) continue;
      const prev = nearest.get(branch.clinicId);
      if (!prev || distanceKm < prev.distanceKm) nearest.set(branch.clinicId, { branch, distanceKm });
    }
    const settings = await this.settingsFor([...nearest.keys()]);
    // pharmacies closed today (vacation, holidays) are not offered
    const closed = await this.availability.closedFacilities([...nearest.keys()]);
    const candidates = [...nearest.entries()]
      .filter(([clinicId]) => !closed.has(clinicId))
      .map(([clinicId, v]) => ({ clinicId, ...v, settings: settings.get(clinicId) ?? null }))
      .filter((c) => !opts.requestsOnly || (c.settings?.acceptsRxRequests ?? true))
      .filter((c) => !opts.deliveryOnly || (c.settings?.deliveryEnabled && c.distanceKm <= Number(c.settings.deliveryRadiusKm)))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, MAX_CANDIDATES);
    if (!candidates.length) return { origin: opts.origin, radiusKm, fullMatches: [], pairSuggestions: [], partialMatches: [] };

    // 2. Stock per pharmacy (new ledger, or legacy stock for pharmacies not migrated yet)
    const clinicIds = candidates.map((c) => c.clinicId);
    // Availability of the branch that would serve the patient (nearest branch of each pharmacy)
    const ledgerStock = await this.ledgerProducts(clinicIds, items, new Map(candidates.map((c) => [c.clinicId, c.branch.id])));
    const migrated = await this.migratedClinics(clinicIds);
    const legacyIds = clinicIds.filter((id) => !migrated.has(id));
    const legacyStock = legacyIds.length ? await this.legacyProducts(legacyIds, items) : new Map<string, CandidateProduct[]>();

    const now = new Date();
    const results: PharmacyResult[] = candidates.map((c) => {
      const isLegacy = !migrated.has(c.clinicId);
      const products = (isLegacy ? legacyStock : ledgerStock).get(c.clinicId) ?? [];
      const ev = evaluatePharmacy(items, products);
      const showPrices = !isLegacy && !!c.settings?.showPricesPublicly;
      const b = c.branch;
      return {
        id: c.clinicId,
        branchId: b.id,
        name: (b as any).clinic?.name ?? '',
        address: b.address ?? null,
        wilaya: b.wilaya ?? null,
        commune: b.commune ?? null,
        phone: b.phoneNumber ?? null,
        logo: b.logoImageUrl || (b as any).clinic?.logoImageUrl || null,
        subdomain: isInternalSubdomain(b.clinic?.subdomain) ? null : b.clinic.subdomain,
        pagePath: facilityPagePath({
          clinicId: c.clinicId, branchId: b.id, subdomain: b.clinic?.subdomain,
          parentClinicId: (b.clinic as any)?.parentClinicId, parentSubdomain: (b.clinic as any)?.parentClinic?.subdomain,
        }),
        parentName: (b.clinic as any)?.parentClinic?.name ?? null,
        lat: b.latitude,
        lng: b.longitude,
        distanceKm: Math.round(c.distanceKm * 100) / 100,
        isOpenNow: isOpenAt({ openingTime: b.openingTime, closingTime: b.closingTime, openDays: b.openDays }, now),
        openingTime: b.openingTime ?? null,
        closingTime: b.closingTime ?? null,
        isFavourite: favourites.has(c.clinicId),
        acceptsRequests: !isLegacy && (c.settings?.acceptsRxRequests ?? true),
        deliveryAvailable: !!c.settings?.deliveryEnabled && c.distanceKm <= Number(c.settings?.deliveryRadiusKm ?? 0),
        deliveryFee: c.settings?.deliveryEnabled ? Number(c.settings.deliveryFee) : null,
        stockConfidence: isLegacy ? 'legacy' : 'ledger',
        coverage: { covered: ev.covered.length, total: items.length },
        covered: ev.covered,
        missing: ev.missing,
        items: showPrices ? ev.items : ev.items.map((i) => ({ ...i, unitPrice: null })),
        estimatedTotal: showPrices ? ev.estimatedTotal : null,
        estimatedPatientShare: null as number | null,
      };
    });
    if (opts.userId) await this.applyChifaEstimates(results, items, opts.userId);
    // Patient requests only reach migrated pharmacies (reservations need the ledger)
    const usable = opts.requestsOnly ? results.filter((r) => r.stockConfidence === 'ledger') : results;

    const byDistance = (a: PharmacyResult, b: PharmacyResult) =>
      a.distanceKm - b.distanceKm || (a.estimatedTotal ?? Infinity) - (b.estimatedTotal ?? Infinity);
    const fullMatches = usable.filter((r) => r.missing.length === 0).sort(byDistance);
    const keys = items.map((i) => i.key);
    const pairs = fullMatches.length ? [] : suggestPairs(keys, usable.map((r) => ({ ...r, id: r.id })));
    const byId = new Map(usable.map((r) => [r.id, r]));
    const limit = opts.limit ?? 20;
    return {
      origin: opts.origin,
      radiusKm,
      fullMatches: fullMatches.slice(0, limit),
      pairSuggestions: pairs.map((p) => ({ ...p, pharmacies: [byId.get(p.pharmacyIds[0])!, byId.get(p.pharmacyIds[1])!] })),
      partialMatches: usable
        .filter((r) => r.missing.length > 0 && r.covered.length > 0)
        .sort((a, b) => b.covered.length - a.covered.length || byDistance(a, b))
        .slice(0, limit),
    };
  }

  /**
   * Patient share of each estimate when the patient is insured at that pharmacy
   * (same split as the POS: chifaLineSplit). Pharmacies without the patient's
   * insurance, or without prices, keep estimatedPatientShare = null.
   */
  private async applyChifaEstimates(results: PharmacyResult[], items: MatchItem[], userId: string) {
    const priced = results.filter((r) => r.estimatedTotal !== null);
    if (!priced.length) return;
    const insurances: Array<{ clinic_id: string; default_rate: number; is_chronic: boolean; shp_reimbursed: boolean | null }> = await this.dataSource.query(
      `SELECT DISTINCT ON (i.clinic_id) i.clinic_id, i.default_rate, i.is_chronic, s.shp_reimbursed
         FROM pharmacy_patient_insurance i
         JOIN patient pt ON pt.id = i.patient_id AND pt.user_id = $1
         LEFT JOIN pharmacy_settings s ON s.clinic_id = i.clinic_id
        WHERE i.clinic_id = ANY($2::uuid[]) AND (i.valid_until IS NULL OR i.valid_until >= CURRENT_DATE)
          AND COALESCE(s.chifa_enabled, false) = true
        ORDER BY i.clinic_id, i.is_chronic DESC`,
      [userId, priced.map((r) => r.id)],
    );
    if (!insurances.length) return;
    const byClinic = new Map(insurances.map((i) => [i.clinic_id, i]));
    const productIds = [...new Set(priced.flatMap((r) => r.items.map((i) => i.productId)).filter((v): v is string => !!v))];
    if (!productIds.length) return;
    const products = await this.dataSource.getRepository(PharmacyProductEntity).find({ where: { id: In(productIds) } });
    const byProduct = new Map(products.map((p) => [p.id, p]));
    const qtyOf = new Map(items.map((i) => [i.key, i.qty]));
    for (const r of priced) {
      const ins = byClinic.get(r.id);
      if (!ins) continue;
      const policy = { defaultRate: Number(ins.default_rate) || 0, isChronic: !!ins.is_chronic, shpReimbursed: ins.shp_reimbursed ?? true };
      let patientCents = 0;
      for (const it of r.items) {
        if (!it.covered || it.unitPrice === null) continue;
        const qty = qtyOf.get(it.key) ?? 1;
        const p = it.productId ? byProduct.get(it.productId) : undefined;
        const split = chifaLineSplit(
          {
            qty,
            unitPrice: it.unitPrice,
            lineTotalCents: Math.round(it.unitPrice * 100) * qty,
            isReimbursable: !!p?.isChifa,
            tarifReference: p?.tarifReference ?? null,
            ppa: p?.ppa ?? null,
            shp: p?.shp ?? null,
            productRate: (p as any)?.reimbursementRate ?? null,
          },
          policy,
        );
        patientCents += split.patientCents;
      }
      r.estimatedPatientShare = patientCents / 100;
    }
  }

  /** Branches of active pharmacies inside a bounding box around the origin. */
  private candidateBranches(origin: { lat: number; lng: number } | null, radiusKm: number, onlyClinicIds: string[] | null) {
    const qb = this.dataSource
      .getRepository(ClinicBranchEntity)
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.clinic', 'c')
      .leftJoinAndSelect('c.parentClinic', 'pc')
      .where('c.facilityType = :ft', { ft: FacilityType.PHARMACY })
      .andWhere('c.isActive = true')
      .andWhere('b.isActive = true');
    if (origin) {
      const dLat = radiusKm / 111;
      const dLng = radiusKm / (111 * Math.max(0.1, Math.cos((origin.lat * Math.PI) / 180)));
      qb.andWhere('b.latitude BETWEEN :minLat AND :maxLat', { minLat: origin.lat - dLat, maxLat: origin.lat + dLat })
        .andWhere('b.longitude BETWEEN :minLng AND :maxLng', { minLng: origin.lng - dLng, maxLng: origin.lng + dLng });
    }
    if (onlyClinicIds) qb.andWhere('c.id IN (:...ids)', { ids: onlyClinicIds });
    return qb.take(500).getMany();
  }

  /**
   * Pharmacies (hospital pharmacies included) holding something that may match one of the
   * items — new product stock (name / DCI) or legacy stock. Only a pre-filter: the real match
   * (stock left, DCI / name rules) runs after.
   */
  private async clinicsStocking(items: MatchItem[]): Promise<string[]> {
    // Typed text as is (keeps accents) + normalized stem / DCI.
    const terms = [
      ...new Set(
        items
          .flatMap((i) => [String(i.name ?? '').trim().toLowerCase(), nameStem(i.name), normalizeText(i.dci)])
          .filter((t) => t && t.length >= 3),
      ),
    ];
    if (!terms.length) return [];
    const likes = terms.map((t) => `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows: Array<{ clinic_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT p.clinic_id FROM pharmacy_product p
         JOIN clinic c ON c.id = p.clinic_id
        WHERE p.deleted_at IS NULL AND c.facility_type = 'PHARMACY' AND c."isActive" = true
          AND (p.name ILIKE ANY($1::text[]) OR COALESCE(p.dci, '') ILIKE ANY($1::text[]))
       UNION
       SELECT DISTINCT s.clinic_id FROM clinic_medication_stock s
         JOIN clinic c ON c.id = s.clinic_id
         LEFT JOIN medication_catalog m ON m.id = s.medication_id
        WHERE c.facility_type = 'PHARMACY' AND c."isActive" = true
          AND (s."customMedicationName" ILIKE ANY($1::text[]) OR m.nom_de_marque ILIKE ANY($1::text[]) OR m.dci ILIKE ANY($1::text[]))
       LIMIT 60`,
      [likes],
    );
    return rows.map((r) => r.clinic_id);
  }

  private async settingsFor(clinicIds: string[]) {
    if (!clinicIds.length) return new Map<string, PharmacySettingsEntity>();
    const rows = await this.dataSource.getRepository(PharmacySettingsEntity).find({ where: { clinicId: In(clinicIds) } });
    return new Map(rows.map((r) => [r.clinicId, r]));
  }

  /** Pharmacies that use the new product/lot stock. */
  private async migratedClinics(clinicIds: string[]): Promise<Set<string>> {
    const rows: Array<{ clinic_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT clinic_id FROM pharmacy_product WHERE clinic_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [clinicIds],
    );
    return new Set(rows.map((r) => r.clinic_id));
  }

  /** Active products that could match any item, with available = sellable − reserved. */
  private async ledgerProducts(clinicIds: string[], items: MatchItem[], branchOf: Map<string, string> = new Map()): Promise<Map<string, CandidateProduct[]>> {
    const medIds = [...new Set(items.map((i) => i.medicationId).filter((v): v is string => !!v))];
    const dcis = [...new Set(items.map((i) => normalizeText(i.dci)).filter(Boolean))];
    const stems = [...new Set(items.filter((i) => !i.medicationId).map((i) => nameStem(i.name)).filter(Boolean))];
    const qb = this.dataSource
      .getRepository(PharmacyProductEntity)
      .createQueryBuilder('p')
      .where('p.clinicId IN (:...clinicIds)', { clinicIds })
      .andWhere('p.status = :st', { st: ProductStatus.ACTIVE });
    const ors: string[] = [];
    if (medIds.length) ors.push('p.medicationId IN (:...medIds)');
    // DCI / name are compared exactly in memory (normalizeText); SQL only narrows down
    dcis.forEach((_, i) => ors.push(`p.dci ILIKE :dci${i}`));
    stems.forEach((_, i) => ors.push(`p.name ILIKE :stem${i}`));
    if (!ors.length) return new Map();
    const params: Record<string, unknown> = { medIds };
    dcis.forEach((d, i) => (params[`dci${i}`] = `%${d.split(' ')[0]}%`));
    stems.forEach((s, i) => (params[`stem${i}`] = `${s}%`));
    qb.andWhere(`(${ors.join(' OR ')})`, params);
    const products = await qb.take(2000).getMany();
    // Branch scoping: stock of the serving branch (pharmacy_branch_stock), not the whole pharmacy
    const branchIds = [...new Set(branchOf.values())];
    const branchRows = products.length && branchIds.length
      ? await this.dataSource.getRepository(PharmacyBranchStockEntity).find({ where: { productId: In(products.map((p) => p.id)), branchId: In(branchIds) } })
      : [];
    const branchStock = new Map(branchRows.map((r) => [`${r.productId}:${r.branchId}`, r]));
    const availableOf = (p: PharmacyProductEntity) => {
      const branchId = branchOf.get(p.clinicId);
      if (!branchId) return Math.max(0, p.totalQuantity - p.reservedQuantity);
      const row = branchStock.get(`${p.id}:${branchId}`);
      return row ? Math.max(0, row.totalQuantity - row.reservedQuantity) : 0;
    };
    const map = new Map<string, CandidateProduct[]>();
    for (const p of products) {
      const list = map.get(p.clinicId) ?? [];
      list.push({
        productId: p.id,
        medicationId: p.medicationId,
        name: p.name,
        dci: p.dci,
        available: availableOf(p),
        salePrice: p.salePrice === null || p.salePrice === undefined ? null : Number(p.salePrice),
      });
      map.set(p.clinicId, list);
    }
    return map;
  }

  /** Same shape from the old clinic stock (no prices, no reservations). */
  private async legacyProducts(clinicIds: string[], items: MatchItem[]): Promise<Map<string, CandidateProduct[]>> {
    const qb = this.dataSource
      .getRepository(ClinicMedicationStockEntity)
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.medication', 'm')
      .where('s.clinicId IN (:...clinicIds)', { clinicIds })
      .andWhere('s.status = :st', { st: stock_status.IN_STOCK })
      .andWhere('s.quantity > 0');
    const narrow = narrowing(items);
    const ors: string[] = [];
    if (narrow.medIds.length) ors.push('s.medicationId IN (:...medIds)');
    narrow.terms.forEach((_, i) => ors.push(`s.customMedicationName ILIKE :t${i} OR m.nom_de_marque ILIKE :t${i} OR m.dci ILIKE :t${i}`));
    if (!ors.length) return new Map();
    const params: Record<string, unknown> = { medIds: narrow.medIds };
    narrow.terms.forEach((t, i) => (params[`t${i}`] = `%${t}%`));
    const rows = await qb.andWhere(`(${ors.join(' OR ')})`, params).take(3000).getMany();
    const map = new Map<string, CandidateProduct[]>();
    for (const s of rows) {
      const list = map.get(s.clinicId) ?? [];
      list.push({
        productId: null,
        medicationId: s.medicationId ?? null,
        name: s.customMedicationName || (s.medication as any)?.nom_de_marque || '',
        dci: (s.medication as any)?.dci ?? null,
        available: s.quantity,
        salePrice: null,
      });
      map.set(s.clinicId, list);
    }
    return map;
  }
}

/** Ids and short search terms used to narrow the SQL before exact matching in memory. */
function narrowing(items: MatchItem[]) {
  const medIds = [...new Set(items.map((i) => i.medicationId).filter((v): v is string => !!v))];
  const terms = [
    ...new Set([
      ...items.map((i) => normalizeText(i.dci).split(' ')[0] ?? ''),
      ...items.filter((i) => !i.medicationId).map((i) => nameStem(i.name)),
    ]),
  ].filter((t) => t.length >= 3);
  return { medIds, terms };
}
