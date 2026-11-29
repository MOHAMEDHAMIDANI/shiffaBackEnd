import { PharmacyBranchStockEntity } from '../stock/entity/pharmacy-branch-stock.entity';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import { staff_permission } from 'src/common/enum/all.enum';
import { MedicationCatalogEntity } from 'src/medication_catalog/entity/medication_catalog.entity';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { PricingService, deriveRegulation } from '../pricing/pricing.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { PharmacyStockMovementEntity } from '../stock/entity/pharmacy-stock-movement.entity';
import {
  PharmacyProductEntity,
  PriceMode,
  ProductFamily,
  ProductStatus,
  ProductStockStatus,
} from './entity/pharmacy-product.entity';
import { PharmacyLotEntity } from './entity/pharmacy-lot.entity';
import {
  CreateProductDto,
  PRODUCT_PRICING_FIELDS,
  ProductQueryDto,
  UpdateLotDto,
  UpdateProductDto,
} from './dto/product.dto';
import { queryRows } from 'src/common/utils/query-rows';

/** EAN-13 ↔ GTIN-14 variants so a scan matches however the code was stored. */
/** 14-digit GTIN with a leading 0 → its 13-digit EAN (the form printed on boxes). */
export function normalizeGtin(code: string): string {
  const c = code.trim();
  return /^0\d{13}$/.test(c) ? c.slice(1) : c;
}

export function barcodeVariants(code: string): string[] {
  const c = code.trim();
  const out = new Set([c]);
  if (/^\d{13}$/.test(c)) out.add('0' + c);
  if (/^0\d{13}$/.test(c)) out.add(c.slice(1));
  return [...out];
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(PharmacyProductEntity)
    private readonly products: Repository<PharmacyProductEntity>,
    @InjectRepository(PharmacyLotEntity)
    private readonly lots: Repository<PharmacyLotEntity>,
    @InjectRepository(PharmacyStockMovementEntity)
    private readonly movements: Repository<PharmacyStockMovementEntity>,
    @InjectRepository(MedicationCatalogEntity)
    private readonly catalog: Repository<MedicationCatalogEntity>,
    private readonly dataSource: DataSource,
    private readonly settings: PharmacySettingsService,
    private readonly pricing: PricingService,
    private readonly ledger: StockLedgerService,
  ) {}

  // ── List / export ───────────────────────────────────────────────────────

  /**
   * Product list. With a branch (branch scoping), quantities, status, filters and
   * sorting use that branch's stock (pharmacy_branch_stock); otherwise the
   * pharmacy-wide totals.
   */
  async list(clinicId: string, q: ProductQueryDto, branchId: string | null = null) {
    const qb = this.products
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId', { clinicId })
      .andWhere('p.deleted_at IS NULL');
    // Sub-selects rather than a join: a join + skip/take makes TypeORM paginate through
    // a DISTINCT sub-query that breaks raw ORDER BY expressions (see query-conventions.spec)
    const bs = (col: string) => `(SELECT bs.${col} FROM pharmacy_branch_stock bs WHERE bs.product_id = p.id AND bs.branch_id = :branchId)`;
    if (branchId) qb.setParameter('branchId', branchId);
    const qtyExpr = branchId ? `COALESCE(${bs('total_quantity')}, 0)` : 'p.total_quantity';
    const statusExpr = branchId ? `COALESCE(${bs('stock_status')}, 'OUT_OF_STOCK')` : 'p.stock_status';
    const expiryExpr = branchId ? bs('nearest_expiry') : 'p.nearest_expiry';
    const lotBranch = branchId ? ' AND l.branch_id = :branchId' : '';

    if (q.q?.trim()) {
      const term = q.q.trim();
      qb.andWhere(
        new Brackets((w) => {
          w.where('p.name ILIKE :like', { like: `%${term}%` })
            .orWhere('p.dci ILIKE :like')
            .orWhere('p.internal_code ILIKE :like')
            .orWhere('p.legacy_code = :exact', { exact: term })
            .orWhere('p.barcodes && :codes', { codes: barcodeVariants(term) });
        }),
      );
    }
    if (q.family) qb.andWhere('p.family = :family', { family: q.family });
    if (q.stockStatus) qb.andWhere(`${statusExpr} = :ss`, { ss: q.stockStatus });
    if (q.status) qb.andWhere('p.status = :st', { st: q.status });
    else qb.andWhere('p.status <> :disc', { disc: ProductStatus.DISCONTINUED });
    if (q.belowMin) qb.andWhere(`${qtyExpr} <= p.min_stock`);
    if (q.isPsychotrope !== undefined) qb.andWhere('p.is_psychotrope = :psy', { psy: q.isPsychotrope });
    if (q.isChifa !== undefined) qb.andWhere('p.is_chifa = :chifa', { chifa: q.isChifa });
    if (q.expiringWithinDays !== undefined) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM pharmacy_lot l WHERE l.product_id = p.id AND l.deleted_at IS NULL AND l.quantity > 0${lotBranch}
                 AND l.expiry_date IS NOT NULL AND l.expiry_date <= CURRENT_DATE + (:days || ' days')::interval)`,
        { days: String(q.expiringWithinDays) },
      );
    }
    if (q.hasQuarantine) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM pharmacy_lot l WHERE l.product_id = p.id AND l.deleted_at IS NULL AND l.status = 'QUARANTINE' AND l.quantity > 0${lotBranch})`,
      );
    }

    const dir = (q.dir ?? 'asc').toUpperCase() as 'ASC' | 'DESC';
    switch (q.sort) {
      case 'totalQuantity': qb.orderBy(qtyExpr, dir); break;
      case 'nearestExpiry': qb.orderBy(expiryExpr, dir, 'NULLS LAST'); break;
      case 'salePrice': qb.orderBy('p.salePrice', dir); break;
      case 'value': qb.orderBy(`${qtyExpr} * p.average_cost`, dir); break;
      case 'updatedAt': qb.orderBy('p.updatedAt', dir); break;
      default: qb.orderBy('p.name', dir);
    }
    qb.addOrderBy('p.id', 'ASC');

    if (q.format) {
      const rows = await this.withBranchStock(await qb.take(20000).getMany(), branchId);
      return buildExport(
        rows,
        [
          { header: 'Désignation', value: (r) => r.name },
          { header: 'DCI', value: (r) => r.dci },
          { header: 'Dosage', value: (r) => r.dosage },
          { header: 'Forme', value: (r) => r.form },
          { header: 'Famille', value: (r) => r.family },
          { header: 'Codes-barres', value: (r) => r.barcodes?.join(' ') },
          { header: 'Code interne', value: (r) => r.internalCode },
          { header: 'Rayon', value: (r) => r.shelfLocation },
          { header: 'Quantité', value: (r) => r.totalQuantity },
          { header: 'Réservé', value: (r) => r.reservedQuantity },
          { header: 'Stock min', value: (r) => r.minStock },
          { header: 'Prochaine péremption', value: (r) => r.nearestExpiry },
          { header: 'PMP', value: (r) => r.averageCost },
          { header: 'PPA', value: (r) => r.ppa },
          { header: 'Prix de vente', value: (r) => r.salePrice },
          { header: 'Valeur (PMP)', value: (r) => round2(r.totalQuantity * r.averageCost) },
          { header: 'Chifa', value: (r) => (r.isChifa ? 'Oui' : 'Non') },
          { header: 'Statut stock', value: (r) => r.stockStatus },
        ],
        `stock-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }

    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const [rawItems, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    const items = await this.withBranchStock(rawItems, branchId);
    return {
      items: items.map((p) => ({ ...p, stockValue: round2(p.totalQuantity * p.averageCost) })),
      total,
      page,
      limit,
    };
  }

  /** Replaces pharmacy-wide quantities with the branch's (branch scoping). */
  private async withBranchStock<T extends PharmacyProductEntity>(products: T[], branchId: string | null): Promise<T[]> {
    if (!branchId || !products.length) return products;
    const rows = await this.dataSource.getRepository(PharmacyBranchStockEntity).find({
      where: { branchId, productId: In(products.map((p) => p.id)) },
    });
    const byProduct = new Map(rows.map((r) => [r.productId, r]));
    return products.map((p) => {
      const b = byProduct.get(p.id);
      return Object.assign(p, {
        totalQuantity: b?.totalQuantity ?? 0,
        reservedQuantity: b?.reservedQuantity ?? 0,
        nearestExpiry: b?.nearestExpiry ?? null,
        stockStatus: b?.stockStatus ?? ProductStockStatus.OUT_OF_STOCK,
      });
    });
  }

  // ── Detail ──────────────────────────────────────────────────────────────

  async get(clinicId: string, id: string, branchId: string | null = null) {
    const [product] = await this.withBranchStock([await this.findOwned(clinicId, id)], branchId);
    const [lots, movements] = await Promise.all([
      this.lots
        .createQueryBuilder('l')
        .where('l.product_id = :id AND l.clinic_id = :clinicId AND l.deleted_at IS NULL', { id, clinicId })
        .andWhere(branchId ? 'l.branch_id = :branchId' : '1=1', { branchId })
        .orderBy(`CASE WHEN l.quantity > 0 THEN 0 ELSE 1 END`, 'ASC')
        .addOrderBy('l.expiry_date', 'ASC', 'NULLS LAST')
        .getMany(),
      this.movements.find({ where: { productId: id, clinicId, ...(branchId ? { branchId } : {}) }, order: { createdAt: 'DESC' }, take: 20 }),
    ]);
    const settings = await this.settings.get(clinicId);
    return {
      ...product,
      stockValue: round2(product.totalQuantity * product.averageCost),
      computedSalePrice: this.pricing.computeSalePrice(product, settings),
      marginPercent: this.pricing.marginPercent(product.salePrice, product.averageCost, product.tvaRate),
      lots,
      movements,
    };
  }

  async listLots(clinicId: string, productId: string) {
    await this.findOwned(clinicId, productId);
    return this.lots.find({
      where: { productId, clinicId },
      order: { expiryDate: 'ASC' },
    });
  }

  // ── POS / scan lookup ───────────────────────────────────────────────────

  async lookup(clinicId: string, code: string, batch?: string, expiry?: string) {
    const variants = barcodeVariants(code);
    const product = await this.products
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL', { clinicId })
      .andWhere(
        new Brackets((w) => {
          w.where('p.barcodes && :codes', { codes: variants })
            .orWhere('p.internal_code = :code', { code: code.trim() })
            .orWhere('p.legacy_code = :code');
        }),
      )
      .orderBy(`CASE WHEN p.status = 'ACTIVE' THEN 0 ELSE 1 END`, 'ASC')
      .getOne();

    if (product) {
      let lot: PharmacyLotEntity | null = null;
      if (batch) {
        lot = await this.lots
          .createQueryBuilder('l')
          .where('l.product_id = :pid AND l.clinic_id = :clinicId AND l.deleted_at IS NULL', { pid: product.id, clinicId })
          .andWhere('l.batch_number = :batch', { batch })
          .andWhere(expiry ? 'l.expiry_date = :expiry' : '1=1', { expiry })
          .getOne();
      }
      return { found: true, product, lot };
    }

    // Not in my products: is it in the national catalog?
    const catalogMatch = /^\d{8,14}$/.test(code.trim())
      ? await this.catalog.findOne({ where: { gtin: In(variants) } })
      : null;
    // The catalogue knows this box and I sell that medicine: link the barcode by itself
    if (catalogMatch) {
      const mine = await this.products.findOne({ where: { clinicId, medicationId: catalogMatch.id, status: ProductStatus.ACTIVE } });
      if (mine) {
        mine.barcodes = [...new Set([...(mine.barcodes ?? []), normalizeGtin(code)])];
        await this.products.save(mine);
        return { found: true, product: mine, lot: null, autoLinked: true };
      }
    }
    return { found: false, product: null, lot: null, catalogMatch };
  }

  /**
   * Scan-to-link: attaches an unknown barcode to one of my products. If the product
   * is a catalogue medicine, the link counts as a vote; two pharmacies agreeing on
   * the same barcode → medicine write it to the national catalogue.
   */
  async linkBarcode(clinicId: string, userId: string, productId: string, rawCode: string) {
    const code = normalizeGtin(rawCode);
    const product = await this.findOwned(clinicId, productId);
    const taken = await this.products
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND p.id <> :id', { clinicId, id: productId })
      .andWhere('p.barcodes && :codes', { codes: barcodeVariants(code) })
      .getOne();
    if (taken) {
      throw new ConflictException({ code: 'BARCODE_TAKEN', message: `This barcode already belongs to ${taken.name}`, productId: taken.id, productName: taken.name });
    }
    product.barcodes = [...new Set([...(product.barcodes ?? []), code])];
    const saved = await this.products.save(product);

    let sharedToCatalog = false;
    if (product.medicationId) {
      await this.dataSource.query(
        `INSERT INTO pharmacy_barcode_vote (gtin, medication_id, clinic_id, user_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (gtin, clinic_id) DO UPDATE SET medication_id = EXCLUDED.medication_id, user_id = EXCLUDED.user_id, created_at = now()`,
        [code, product.medicationId, clinicId, userId],
      );
      const [agree] = await this.dataSource.query(
        `SELECT COUNT(DISTINCT clinic_id)::int AS n FROM pharmacy_barcode_vote WHERE gtin = $1 AND medication_id = $2`,
        [code, product.medicationId],
      );
      if (Number(agree?.n) >= 2) {
        // Only when the catalogue has no GTIN for this medicine and no other medicine uses it
        const res = await this.dataSource.query(
          `UPDATE medication_catalog SET gtin = $1
            WHERE id = $2 AND (gtin IS NULL OR gtin = '')
              AND NOT EXISTS (SELECT 1 FROM medication_catalog o WHERE o.gtin = $1 AND o.id <> $2)
          RETURNING id`,
          [code, product.medicationId],
        );
        sharedToCatalog = queryRows(res).length > 0;
      }
    }
    return { product: saved, sharedToCatalog };
  }

  async search(clinicId: string, term: string, limit = 20) {
    const t = term.trim();
    if (t.length < 2) return [];
    return this.products
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND p.status = :active', { clinicId, active: ProductStatus.ACTIVE })
      .andWhere(
        new Brackets((w) => {
          w.where('p.name ILIKE :like', { like: `%${t}%` })
            .orWhere('p.dci ILIKE :like')
            .orWhere('p.internal_code ILIKE :prefix', { prefix: `${t}%` })
            .orWhere('p.barcodes && :codes', { codes: barcodeVariants(t) });
        }),
      )
      .orderBy(
        `CASE WHEN p.name ILIKE :prefix THEN 0 WHEN p.dci ILIKE :prefix THEN 1 ELSE 2 END`,
        'ASC',
      )
      .addOrderBy('p.total_quantity > 0', 'DESC')
      .addOrderBy('p.name', 'ASC')
      .setParameter('prefix', `${t}%`)
      .take(limit)
      .getMany();
  }

  // ── National catalog ────────────────────────────────────────────────────

  async searchCatalog(clinicId: string, term: string, limit = 20) {
    const t = term.trim();
    if (t.length < 2) return [];
    const rows = await this.catalog
      .createQueryBuilder('m')
      .where('m.isActive = true')
      .andWhere(
        new Brackets((w) => {
          w.where('m.nom_de_marque ILIKE :like', { like: `%${t}%` })
            .orWhere('m.dci ILIKE :like')
            .orWhere('m.gtin IN (:...codes)', { codes: barcodeVariants(t) });
        }),
      )
      .orderBy(`CASE WHEN m.nom_de_marque ILIKE :prefix THEN 0 WHEN m.dci ILIKE :prefix THEN 1 ELSE 2 END`, 'ASC')
      .addOrderBy('m.nom_de_marque', 'ASC')
      .setParameter('prefix', `${t}%`)
      .take(limit)
      .getMany();
    if (!rows.length) return [];
    const mine = await this.products.find({
      select: ['id', 'medicationId'],
      where: { clinicId, medicationId: In(rows.map((r) => r.id)) },
    });
    const owned = new Map(mine.map((m) => [m.medicationId, m.id]));
    return rows.map((r) => ({
      ...r,
      ...deriveRegulation(r.liste_toxico),
      alreadyInMyProducts: owned.has(r.id),
      productId: owned.get(r.id) ?? null,
    }));
  }

  // ── Create ──────────────────────────────────────────────────────────────

  async create(ctx: PharmacyContext, dto: CreateProductDto): Promise<PharmacyProductEntity> {
    const settings = await this.settings.get(ctx.clinicId);
    const draft = this.products.create({
      clinicId: ctx.clinicId,
      createdById: ctx.userId,
      updatedById: ctx.userId,
      minStock: settings.lowStockDefault,
      family: ProductFamily.MEDICAMENT,
      priceMode: PriceMode.MANUAL,
      barcodes: [],
    });

    if (dto.medicationId) {
      const med = await this.catalog.findOne({ where: { id: dto.medicationId } });
      if (!med) throw new NotFoundException('Medication not found in the national catalog');
      const existing = await this.products.findOne({
        where: { clinicId: ctx.clinicId, medicationId: med.id, branchId: dto.branchId ?? IsNull() },
      });
      if (existing) throw new ConflictException({ message: 'This medication already has a product card', productId: existing.id });
      Object.assign(draft, this.fromCatalog(med));
    }

    Object.assign(draft, stripUndefined({ ...dto, barcodes: undefined }));
    draft.barcodes = normalizeBarcodes([...(draft.barcodes ?? []), ...(dto.barcodes ?? [])]);
    if (!draft.name?.trim()) throw new BadRequestException('Product name is required');
    if (dto.priceMode === undefined && draft.ppa) draft.priceMode = PriceMode.PPA_SHP;
    await this.assertBarcodesFree(ctx.clinicId, draft.barcodes);

    if (draft.priceMode !== PriceMode.MANUAL) draft.salePrice = this.pricing.computeSalePrice(draft, settings);
    return this.products.save(draft);
  }

  /** Bulk-create product cards from the national catalog; skips existing ones. */
  async createFromCatalog(ctx: PharmacyContext, medicationIds: string[]) {
    const ids = [...new Set(medicationIds)];
    const settings = await this.settings.get(ctx.clinicId);
    const meds = await this.catalog.find({ where: { id: In(ids) } });
    const existing = await this.products.find({
      select: ['id', 'medicationId'],
      where: { clinicId: ctx.clinicId, medicationId: In(ids) },
    });
    const have = new Set(existing.map((e) => e.medicationId));

    const toCreate = meds
      .filter((m) => !have.has(m.id))
      .map((m) => {
        const p = this.products.create({
          clinicId: ctx.clinicId,
          createdById: ctx.userId,
          updatedById: ctx.userId,
          minStock: settings.lowStockDefault,
          ...this.fromCatalog(m),
        });
        if (p.priceMode !== PriceMode.MANUAL) p.salePrice = this.pricing.computeSalePrice(p, settings);
        return p;
      });
    const created = toCreate.length ? await this.products.save(toCreate) : [];
    return {
      created: created.length,
      skipped: ids.length - created.length,
      products: created,
      notFound: ids.filter((id) => !meds.some((m) => m.id === id)),
    };
  }

  private fromCatalog(med: MedicationCatalogEntity): Partial<PharmacyProductEntity> {
    const regulation = deriveRegulation(med.liste_toxico);
    const ppa = med.ppaReference !== null && med.ppaReference !== undefined ? Number(med.ppaReference) : null;
    return {
      medicationId: med.id,
      name: [med.nom_de_marque, med.dosage, med.forme].filter(Boolean).join(' ').slice(0, 255) || med.dci || 'Médicament',
      dci: med.dci?.slice(0, 255) ?? null,
      dosage: med.dosage?.slice(0, 100) ?? null,
      form: med.forme?.slice(0, 100) ?? null,
      packaging: med.conditionnement?.slice(0, 150) ?? null,
      laboratory: med.laboratoire?.slice(0, 150) ?? null,
      family: ProductFamily.MEDICAMENT,
      barcodes: med.gtin ? normalizeBarcodes([med.gtin]) : [],
      ppa,
      priceMode: ppa ? PriceMode.PPA_SHP : PriceMode.MANUAL,
      tarifReference: med.tarifReference !== null && med.tarifReference !== undefined ? Number(med.tarifReference) : null,
      isChifa: !!med.isReimbursable,
      reimbursementRate: med.reimbursementRate ?? null,
      tvaRate: 0,
      ...regulation,
    };
  }

  // ── Update / delete ─────────────────────────────────────────────────────

  async update(ctx: PharmacyContext, id: string, dto: UpdateProductDto) {
    const product = await this.findOwned(ctx.clinicId, id);
    const changed = Object.keys(stripUndefined(dto));
    const pricing = new Set<string>(PRODUCT_PRICING_FIELDS);
    if (
      changed.some((k) => pricing.has(k)) &&
      !ctx.isOwner &&
      !ctx.permissions.has(staff_permission.PHARMACY_PRICING)
    ) {
      throw new ForbiddenException('Changing prices requires PHARMACY_PRICING');
    }

    if (dto.barcodes) {
      dto.barcodes = normalizeBarcodes(dto.barcodes);
      await this.assertBarcodesFree(ctx.clinicId, dto.barcodes, id);
    }
    Object.assign(product, stripUndefined(dto), { updatedById: ctx.userId });

    if (product.priceMode !== PriceMode.MANUAL && changed.some((k) => pricing.has(k) || k === 'priceMode')) {
      const settings = await this.settings.get(ctx.clinicId);
      product.salePrice = this.pricing.computeSalePrice(product, settings);
    }
    await this.products.save(product);

    // Thresholds / status affect the stock status → recompute via the ledger.
    if (changed.some((k) => k === 'minStock' || k === 'status')) {
      await this.ledger.transaction((tx) => this.ledger.refreshProductAggregate(tx, ctx.clinicId, id), ctx.branchId);
    }
    return this.get(ctx.clinicId, id);
  }

  async remove(ctx: PharmacyContext, id: string) {
    const product = await this.findOwned(ctx.clinicId, id);
    const [{ remaining }] = await this.dataSource.query(
      `SELECT COALESCE(SUM(ABS(quantity)), 0)::int AS remaining FROM pharmacy_lot
        WHERE product_id = $1 AND clinic_id = $2 AND deleted_at IS NULL`,
      [id, ctx.clinicId],
    );
    if (Number(remaining) > 0) {
      throw new BadRequestException('This product still has stock. Adjust its lots to zero before deleting it.');
    }
    product.updatedById = ctx.userId;
    await this.products.save(product);
    await this.products.softDelete({ id, clinicId: ctx.clinicId });
    return { deleted: true };
  }

  async updateLot(ctx: PharmacyContext, lotId: string, dto: UpdateLotDto) {
    if (dto.ppaOnBox !== undefined && !ctx.isOwner && !ctx.permissions.has(staff_permission.PHARMACY_PRICING)) {
      throw new ForbiddenException('Changing prices requires PHARMACY_PRICING');
    }
    return this.ledger.transaction((tx) =>
      this.ledger.correctLot(tx, {
        clinicId: ctx.clinicId,
        userId: ctx.userId,
        lotId,
        reason: dto.reason,
        changes: {
          batchNumber: dto.batchNumber,
          expiryDate: dto.expiryDate,
          ppaOnBox: dto.ppaOnBox,
          status: dto.status,
        },
      }),
    ctx.branchId,);
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  async findOwned(clinicId: string, id: string): Promise<PharmacyProductEntity> {
    const product = await this.products.findOne({ where: { id, clinicId } });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async assertBarcodesFree(clinicId: string, barcodes: string[], exceptId?: string) {
    if (!barcodes.length) return;
    const variants = barcodes.flatMap(barcodeVariants);
    const qb = this.products
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL', { clinicId })
      .andWhere('p.barcodes && :codes', { codes: variants });
    if (exceptId) qb.andWhere('p.id <> :exceptId', { exceptId });
    const clash = await qb.getOne();
    if (clash) {
      throw new ConflictException({ message: `Barcode already used by "${clash.name}"`, productId: clash.id });
    }
  }
}

function round2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Stores codes as given, deduplicated; EAN-13 and GTIN-14 of the same code count once. */
export function normalizeBarcodes(codes: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of codes) {
    const c = String(raw).trim();
    if (!c) continue;
    const key = c.length === 14 && c.startsWith('0') ? c.slice(1) : c;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}
