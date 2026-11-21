import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MedicationCatalogEntity } from 'src/medication_catalog/entity/medication_catalog.entity';
import { MedicalCatalogEntity } from 'src/medical_catalog/entity/medical_catalog.entity';
import { catalog_item_type } from 'src/common/enum/all.enum';

const MEDICATION_FIELDS = [
  'dci',
  'nom_de_marque',
  'forme',
  'dosage',
  'conditionnement',
  'laboratoire',
  'pays',
  'status',
  'isActive',
  'gtin',
  'registrationNumber',
  'ppaReference',
  'tarifReference',
  'isReimbursable',
  'reimbursementRate',
  'therapeuticClass',
] as const;
const MEDICAL_FIELDS = [
  'type',
  'code',
  'codeSystem',
  'labelFr',
  'labelAr',
  'labelEn',
  'synonyms',
  'category',
  'status',
  'isActive',
  'payload',
] as const;

const pick = (src: any, keys: readonly string[]) =>
  Object.fromEntries(
    keys.filter((k) => src?.[k] !== undefined).map((k) => [k, src[k]]),
  );

/** Same normalisation as MedicalCatalogRepository.buildSearchText */
const searchText = (
  labelFr?: string | null,
  synonyms?: string[] | null,
  code?: string | null,
) =>
  [labelFr, ...(synonyms || []), code]
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Shared (global) catalogs used by every facility: medications and medical items. */
@Injectable()
export class AdminCatalogService {
  constructor(private readonly dataSource: DataSource) {}

  private page(p: any, s: any) {
    const pg = Math.max(1, Number(p) || 1);
    const size = Math.min(100, Math.max(1, Number(s) || 25));
    return { pg, size };
  }

  async stats() {
    const [[meds], medical] = await Promise.all([
      this.dataSource.query(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE "isActive")::int AS active,
               COUNT(*) FILTER (WHERE is_reimbursable)::int AS reimbursable
          FROM medication_catalog`),
      this.dataSource
        .query(`SELECT type, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE "isActive")::int AS active
                               FROM medical_catalog GROUP BY type ORDER BY type`),
    ]);
    return { medications: meds, medical };
  }

  // ─── Medications ───────────────────────────────────────────────────────

  async listMedications(q: {
    search?: string;
    status?: string;
    active?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { pg, size } = this.page(q.page, q.pageSize);
    const qb = this.dataSource
      .getRepository(MedicationCatalogEntity)
      .createQueryBuilder('m')
      .orderBy('m.dci', 'ASC')
      .addOrderBy('m.nom_de_marque', 'ASC')
      .skip((pg - 1) * size)
      .take(size);
    if (q.search) {
      qb.andWhere(
        '(m.dci ILIKE :q OR m.nom_de_marque ILIKE :q OR m.laboratoire ILIKE :q OR m.gtin ILIKE :q OR m.registrationNumber ILIKE :q)',
        {
          q: `%${q.search}%`,
        },
      );
    }
    if (q.status) qb.andWhere('m.status = :st', { st: q.status });
    if (q.active === 'true' || q.active === 'false')
      qb.andWhere('m.isActive = :a', { a: q.active === 'true' });
    const [items, total] = await qb.getManyAndCount();
    return { items, total, page: pg, pageSize: size };
  }

  async createMedication(body: any) {
    const data = pick(body, MEDICATION_FIELDS);
    if (!data.dci?.toString().trim())
      throw new BadRequestException('DCI is required');
    const repo = this.dataSource.getRepository(MedicationCatalogEntity);
    return repo.save(
      repo.create({ isActive: true, status: 'ACTIVE', ...data }),
    );
  }

  async updateMedication(id: string, body: any) {
    const repo = this.dataSource.getRepository(MedicationCatalogEntity);
    const item = await repo.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Medication not found');
    Object.assign(item, pick(body, MEDICATION_FIELDS));
    return repo.save(item);
  }

  // ─── Medical catalog (diagnoses, lab panels, imaging protocols…) ────────

  async listMedical(q: {
    type?: string;
    search?: string;
    active?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { pg, size } = this.page(q.page, q.pageSize);
    const qb = this.dataSource
      .getRepository(MedicalCatalogEntity)
      .createQueryBuilder('c')
      .orderBy('c.labelFr', 'ASC')
      .skip((pg - 1) * size)
      .take(size);
    if (q.type) qb.andWhere('c.type = :type', { type: q.type });
    if (q.search) {
      qb.andWhere(
        '(c.labelFr ILIKE :q OR c.labelAr ILIKE :q OR c.code ILIKE :q OR c.searchText ILIKE :q)',
        { q: `%${q.search}%` },
      );
    }
    if (q.active === 'true' || q.active === 'false')
      qb.andWhere('c.isActive = :a', { a: q.active === 'true' });
    const [items, total] = await qb.getManyAndCount();
    return { items, total, page: pg, pageSize: size };
  }

  async createMedical(body: any) {
    const data: any = pick(body, MEDICAL_FIELDS);
    if (!Object.values(catalog_item_type).includes(data.type))
      throw new BadRequestException('Unknown catalog type');
    if (!data.labelFr?.toString().trim())
      throw new BadRequestException('French label is required');
    const repo = this.dataSource.getRepository(MedicalCatalogEntity);
    return repo.save(
      repo.create({
        isActive: true,
        status: 'ACTIVE',
        synonyms: [],
        payload: {},
        ...data,
        searchText: searchText(data.labelFr, data.synonyms, data.code),
      }),
    );
  }

  async updateMedical(id: string, body: any) {
    const repo = this.dataSource.getRepository(MedicalCatalogEntity);
    const item = await repo.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Catalog item not found');
    const data: any = pick(body, MEDICAL_FIELDS);
    delete data.type; // the type of an existing item never changes
    Object.assign(item, data);
    (item as any).searchText = searchText(
      item.labelFr,
      item.synonyms,
      item.code,
    );
    return repo.save(item);
  }
}
