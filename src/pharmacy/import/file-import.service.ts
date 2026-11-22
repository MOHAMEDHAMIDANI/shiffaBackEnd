import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, StreamableFile } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as XLSX from 'xlsx';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { ProductsService, barcodeVariants } from '../products/products.service';
import { PharmacyProductEntity, PriceMode, ProductFamily } from '../products/entity/pharmacy-product.entity';
import { PharmacyLotEntity, UNKNOWN_BATCH } from '../products/entity/pharmacy-lot.entity';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { MovementSourceType, MovementType } from '../stock/entity/pharmacy-stock-movement.entity';
import { PharmacySupplierEntity, SupplierLedgerType } from '../purchasing/entity/supplier.entity';
import { SupplierLedgerService } from '../purchasing/supplier-ledger.service';
import { CreditLedgerService } from '../credits/credit-ledger.service';
import { CreditEntryType, CustomerAccountEntity, CustomerAccountStatus } from '../credits/entity/credit.entity';
import { ImportJobEntity, ImportJobStatus, ImportRowIssue } from './import-job.entity';
import {
  IMPORT_FIELDS,
  ImportType,
  parseBool,
  parseDate,
  parseFamily,
  parseNumber,
  suggestMapping,
} from './import-presets';

const MAX_ROWS = 20000;
const AUTO_MATCH = 0.85;
const REVIEW_MATCH = 0.45;
const CHUNK = 100;

export interface ImportOptions {
  /** STOCK_LOTS / SUPPLIERS balance: SET = make quantities equal to the file (re-import safe), ADD = add to existing. */
  mode?: 'SET' | 'ADD';
  /** Update existing products/suppliers found by code / barcode / name. */
  updateExisting?: boolean;
}

export interface CatalogCandidate {
  medicationId: string;
  label: string;
  score: number;
}

export interface RowPlan {
  row: number;
  action: 'CREATE' | 'UPDATE' | 'SKIP';
  /** existing product / supplier */
  targetId?: string | null;
  medicationId?: string | null;
  candidates?: CatalogCandidate[];
  needsReview?: boolean;
  label?: string;
}

/** Decision for a review row: a catalog medication id, CUSTOM (no link) or SKIP. */
export type ReviewDecision = string | 'CUSTOM' | 'SKIP';

@Injectable()
export class FileImportService {
  private readonly logger = new Logger(FileImportService.name);

  constructor(
    @InjectRepository(ImportJobEntity)
    private readonly jobs: Repository<ImportJobEntity>,
    private readonly dataSource: DataSource,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
    private readonly supplierLedger: SupplierLedgerService,
    private readonly creditLedger: CreditLedgerService,
  ) {}

  // ── Templates ───────────────────────────────────────────────────────────

  template(type: ImportType): StreamableFile {
    const fields = IMPORT_FIELDS[type];
    if (!fields) throw new BadRequestException('Unknown import type');
    const examples: Record<ImportType, Record<string, unknown>> = {
      PRODUCTS: { code: 'P0001', name: 'DOLIPRANE 1000 mg cp B/8', dci: 'Paracétamol', dosage: '1000 mg', form: 'Comprimé', barcode: '6130000000000', family: 'Médicament', purchasePrice: 95.5, ppa: 125, shp: 30, tarifReference: 110, chifa: 'Oui', minStock: 10, maxStock: 60, shelf: 'A3' },
      STOCK_LOTS: { code: 'P0001', barcode: '6130000000000', name: 'DOLIPRANE 1000 mg cp B/8', batch: 'L2401', expiry: '31/01/2027', quantity: 24, purchasePrice: 95.5, ppa: 125 },
      CUSTOMERS: { code: 'C001', name: 'Benali Karim', phone: '0661 00 00 00', address: 'Cité 200 logements, Blida', nationalId: '', creditLimit: 5000, balance: 1250 },
      SUPPLIERS: { code: 'F001', name: 'Grossiste Exemple SARL', contactName: 'M. Ali', phone: '0550 00 00 00', email: 'contact@exemple.dz', address: 'Zone industrielle', wilaya: 'Alger', nif: '000000000000000', rc: '00B0000000', nis: '000000000000000', art: '00000000000', balance: 0 },
    };
    const header = fields.map((f) => f.aliases[0]!.replace(/\b\w/g, (c) => c.toUpperCase()));
    const sheet = XLSX.utils.aoa_to_sheet([header, fields.map((f) => examples[type][f.key] ?? '')]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Import');
    const notes = XLSX.utils.aoa_to_sheet([
      ['Colonne', 'Obligatoire'],
      ...fields.map((f, i) => [header[i], f.required ? 'Oui' : 'Non']),
    ]);
    XLSX.utils.book_append_sheet(book, notes, 'Notes');
    const buffer: Buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="modele-import-${type.toLowerCase()}.xlsx"`,
    });
  }

  // ── 1. Upload ───────────────────────────────────────────────────────────

  async upload(ctx: PharmacyContext, type: ImportType, file: Express.Multer.File) {
    if (!IMPORT_FIELDS[type]) throw new BadRequestException('Unknown import type');
    if (!file?.buffer?.length) throw new BadRequestException('Empty file');
    const { headers, rows } = this.parseFile(file);
    if (!rows.length) throw new BadRequestException('No data rows found in the file');
    if (rows.length > MAX_ROWS) throw new BadRequestException(`Too many rows (max ${MAX_ROWS})`);

    const job = await this.jobs.save(
      this.jobs.create({
        clinicId: ctx.clinicId,
        type,
        fileName: file.originalname?.slice(0, 255) || 'import',
        status: ImportJobStatus.UPLOADED,
        headers,
        rows,
        totalRows: rows.length,
        mapping: suggestMapping(type, headers),
        createdById: ctx.userId,
      }),
    );
    return this.summary(job);
  }

  private parseFile(file: Express.Multer.File): { headers: string[]; rows: Array<Record<string, unknown>> } {
    const isText = /\.(csv|txt)$/i.test(file.originalname ?? '') || /csv|text\/plain/.test(file.mimetype ?? '');
    let book: XLSX.WorkBook;
    try {
      if (isText) {
        let text: string;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
        } catch {
          text = new TextDecoder('windows-1252').decode(file.buffer); // common for French exports
        }
        book = XLSX.read(text.replace(/^﻿/, ''), { type: 'string', raw: false });
      } else {
        book = XLSX.read(file.buffer, { type: 'buffer', cellDates: true });
      }
    } catch {
      throw new BadRequestException('Unreadable file. Use .xlsx, .xls or .csv');
    }
    const sheet = book.Sheets[book.SheetNames[0]!];
    if (!sheet) throw new BadRequestException('The file has no sheet');
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true, blankrows: false });
    // Header = first row with at least two non-empty cells (exports often start with a title)
    const headerIdx = matrix.findIndex((r) => (r as unknown[]).filter((c) => String(c ?? '').trim() !== '').length >= 2);
    if (headerIdx < 0) return { headers: [], rows: [] };
    const rawHeaders = (matrix[headerIdx] as unknown[]).map((h, i) => String(h ?? '').trim() || `Colonne ${i + 1}`);
    const headers = dedupe(rawHeaders);
    const rows = matrix
      .slice(headerIdx + 1)
      .filter((r) => (r as unknown[]).some((c) => String(c ?? '').trim() !== ''))
      .map((r, i) => {
        const o: Record<string, unknown> = { __row: headerIdx + i + 2 };
        headers.forEach((h, j) => {
          const v = (r as unknown[])[j];
          o[h] = v instanceof Date ? v.toISOString().slice(0, 10) : v;
        });
        return o;
      });
    return { headers, rows };
  }

  // ── 2. Mapping + dry run ────────────────────────────────────────────────

  async validate(ctx: PharmacyContext, id: string, mapping: Record<string, string>, options: ImportOptions = {}) {
    const job = await this.getJob(ctx.clinicId, id);
    if ([ImportJobStatus.IMPORTING, ImportJobStatus.COMPLETED].includes(job.status)) {
      throw new BadRequestException('This import has already been run');
    }
    const fields = IMPORT_FIELDS[job.type];
    const missing = fields.filter((f) => f.required && !mapping[f.key]);
    if (missing.length) throw new BadRequestException(`Required columns not mapped: ${missing.map((m) => m.key).join(', ')}`);
    for (const header of Object.values(mapping)) {
      if (header && !job.headers.includes(header)) throw new BadRequestException(`Unknown column "${header}"`);
    }

    const issues: ImportRowIssue[] = [];
    const plans: RowPlan[] = [];
    const records = job.rows.map((r) => this.extract(job.type, r, mapping, issues));

    if (job.type === 'SUPPLIERS') {
      for (const rec of records) plans.push(await this.planSupplier(ctx.clinicId, rec, issues));
    } else if (job.type === 'CUSTOMERS') {
      for (const rec of records) plans.push(await this.planCustomer(ctx.clinicId, rec, issues));
    } else {
      for (const rec of records) plans.push(await this.planProduct(ctx.clinicId, job.type, rec, issues));
    }

    const counts = {
      total: job.totalRows,
      create: plans.filter((p) => p.action === 'CREATE').length,
      update: plans.filter((p) => p.action === 'UPDATE').length,
      skip: plans.filter((p) => p.action === 'SKIP').length,
      review: plans.filter((p) => p.needsReview).length,
      errors: new Set(issues.filter((i) => i.level === 'error').map((i) => i.row)).size,
      warnings: issues.filter((i) => i.level === 'warning').length,
      catalogMatched: plans.filter((p) => p.medicationId && !p.needsReview).length,
    };

    job.mapping = mapping;
    job.options = { mode: options.mode ?? 'SET', updateExisting: options.updateExisting ?? true };
    job.status = ImportJobStatus.VALIDATED;
    job.result = { counts, issues: issues.slice(0, 2000), plans };
    await this.jobs.save(job);
    return this.summary(job);
  }

  private extract(type: ImportType, row: Record<string, unknown>, mapping: Record<string, string>, issues: ImportRowIssue[]) {
    const rowNo = Number(row.__row);
    const get = (k: string) => (mapping[k] ? row[mapping[k]!] : undefined);
    const str = (k: string, max = 255) => {
      const v = get(k);
      const s = v === undefined || v === null ? '' : String(v).trim();
      return s ? s.slice(0, max) : null;
    };
    const num = (k: string) => {
      const v = get(k);
      const n = parseNumber(v);
      if (v !== undefined && v !== '' && v !== null && n === null) issues.push({ row: rowNo, field: k, value: v, message: 'Nombre invalide', level: 'warning' });
      return n;
    };
    const rec: Record<string, any> = { row: rowNo };
    for (const f of IMPORT_FIELDS[type]) {
      switch (f.key) {
        case 'purchasePrice': case 'ppa': case 'shp': case 'salePrice': case 'tva': case 'tarifReference':
        case 'minStock': case 'maxStock': case 'quantity': case 'balance': case 'creditLimit':
          rec[f.key] = num(f.key); break;
        case 'expiry': {
          const raw = get('expiry');
          rec.expiry = parseDate(raw);
          if (raw !== undefined && raw !== '' && !rec.expiry) issues.push({ row: rowNo, field: 'expiry', value: raw, message: 'Date de péremption illisible', level: 'warning' });
          break;
        }
        case 'chifa': rec.chifa = parseBool(get('chifa')); break;
        case 'family': rec.family = parseFamily(get('family')); break;
        case 'barcode': {
          const b = str('barcode', 20)?.replace(/\s/g, '') ?? null;
          rec.barcode = b && /^\d{8,14}$/.test(b) ? b : null;
          if (b && !rec.barcode) issues.push({ row: rowNo, field: 'barcode', value: b, message: 'Code-barres ignoré (format)', level: 'warning' });
          break;
        }
        default: rec[f.key] = str(f.key);
      }
    }
    for (const f of IMPORT_FIELDS[type]) {
      if (f.required && (rec[f.key] === null || rec[f.key] === undefined)) {
        issues.push({ row: rowNo, field: f.key, message: 'Valeur obligatoire manquante', level: 'error' });
      }
    }
    if (type === 'STOCK_LOTS') {
      if (rec.quantity !== null && (!Number.isInteger(rec.quantity) || rec.quantity < 0)) {
        issues.push({ row: rowNo, field: 'quantity', value: rec.quantity, message: 'Quantité entière positive attendue', level: 'error' });
      }
      if (!rec.code && !rec.barcode && !rec.name) issues.push({ row: rowNo, message: 'Aucun code, code-barres ou désignation', level: 'error' });
      if (!rec.expiry) issues.push({ row: rowNo, field: 'expiry', message: 'Péremption inconnue', level: 'warning' });
    }
    return rec;
  }

  private async planProduct(clinicId: string, type: ImportType, rec: Record<string, any>, issues: ImportRowIssue[]): Promise<RowPlan> {
    const row = rec.row as number;
    const label = rec.name ?? rec.code ?? rec.barcode ?? `#${row}`;
    if (issues.some((i) => i.row === row && i.level === 'error')) return { row, action: 'SKIP', label };
    if (type === 'STOCK_LOTS' && !rec.quantity) return { row, action: 'SKIP', label };

    const existing = await this.findProduct(clinicId, rec);
    if (existing) return { row, action: 'UPDATE', targetId: existing.id, label };

    // Not one of my products yet → national catalog
    const candidates = await this.catalogCandidates(rec);
    const best = candidates[0];
    if (best && best.score >= AUTO_MATCH) return { row, action: 'CREATE', medicationId: best.medicationId, candidates: candidates.slice(0, 1), label };
    if (best && best.score >= REVIEW_MATCH) return { row, action: 'CREATE', medicationId: null, candidates, needsReview: true, label };
    if (!rec.name) {
      issues.push({ row, message: 'Produit introuvable et sans désignation pour le créer', level: 'error' });
      return { row, action: 'SKIP', label };
    }
    return { row, action: 'CREATE', medicationId: null, label };
  }

  private async findProduct(clinicId: string, rec: Record<string, any>): Promise<PharmacyProductEntity | null> {
    const repo = this.dataSource.getRepository(PharmacyProductEntity);
    if (rec.code) {
      const p = await repo.findOne({ where: { clinicId, legacyCode: rec.code } });
      if (p) return p;
    }
    if (rec.barcode) {
      const p = await repo
        .createQueryBuilder('p')
        .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND p.barcodes && :codes', { clinicId, codes: barcodeVariants(rec.barcode) })
        .getOne();
      if (p) return p;
    }
    if (rec.name) {
      return repo
        .createQueryBuilder('p')
        .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND lower(p.name) = lower(:name)', { clinicId, name: rec.name })
        .getOne();
    }
    return null;
  }

  private async catalogCandidates(rec: Record<string, any>): Promise<CatalogCandidate[]> {
    if (rec.barcode) {
      const [byGtin] = await this.dataSource.query(
        `SELECT id, concat_ws(' ', nom_de_marque, dosage, forme) AS label FROM medication_catalog
          WHERE "isActive" = true AND gtin = ANY($1) LIMIT 1`,
        [barcodeVariants(rec.barcode)],
      );
      if (byGtin) return [{ medicationId: byGtin.id, label: byGtin.label, score: 1 }];
    }
    const text = [rec.name, rec.dosage].filter(Boolean).join(' ').trim();
    if (text.length < 3) return [];
    const brand = firstWord(rec.name ?? text);
    const rows = await this.dataSource.query(
      `SELECT id, nom_de_marque AS brand, concat_ws(' ', nom_de_marque, dosage, forme) AS label,
              similarity(lower(concat_ws(' ', nom_de_marque, dosage, forme)), lower($1)) AS score
         FROM medication_catalog
        WHERE "isActive" = true AND (nom_de_marque % $2 OR lower(nom_de_marque) = lower($2))
        ORDER BY score DESC
        LIMIT 8`,
      [text, brand],
    );
    return rows
      .map((r: any) => ({
        medicationId: r.id,
        label: r.label,
        score: boostedScore(Number(r.score), brand, r.brand, text, r.label),
      }))
      .sort((a: CatalogCandidate, b: CatalogCandidate) => b.score - a.score)
      .slice(0, 5);
  }

  private async planSupplier(clinicId: string, rec: Record<string, any>, issues: ImportRowIssue[]): Promise<RowPlan> {
    const row = rec.row as number;
    if (issues.some((i) => i.row === row && i.level === 'error')) return { row, action: 'SKIP', label: rec.name };
    const existing = await this.findSupplier(clinicId, rec);
    return existing ? { row, action: 'UPDATE', targetId: existing.id, label: rec.name } : { row, action: 'CREATE', label: rec.name };
  }

  private async findSupplier(clinicId: string, rec: Record<string, any>) {
    const repo = this.dataSource.getRepository(PharmacySupplierEntity);
    if (rec.code) {
      const s = await repo.findOne({ where: { clinicId, legacyCode: rec.code } });
      if (s) return s;
    }
    if (!rec.name) return null;
    return repo
      .createQueryBuilder('s')
      .where('s.clinic_id = :clinicId AND s.deleted_at IS NULL AND lower(s.name) = lower(:name)', { clinicId, name: rec.name })
      .getOne();
  }

  // ── 3. Commit ───────────────────────────────────────────────────────────

  async commit(ctx: PharmacyContext, id: string, decisions: Record<string, ReviewDecision> = {}) {
    // Atomically move VALIDATED → IMPORTING so a job can never run twice.
    const claimed = await this.jobs
      .createQueryBuilder()
      .update(ImportJobEntity)
      .set({ status: ImportJobStatus.IMPORTING })
      .where('id = :id AND clinic_id = :clinicId AND status = :st', { id, clinicId: ctx.clinicId, st: ImportJobStatus.VALIDATED })
      .execute();
    if (!claimed.affected) throw new BadRequestException('Run the verification step before importing (or this import already ran)');

    const job = await this.getJob(ctx.clinicId, id);
    const plans: RowPlan[] = job.result?.plans ?? [];
    const planByRow = new Map(plans.map((p) => [p.row, p]));
    const issues: ImportRowIssue[] = [...(job.result?.issues ?? [])];
    const records = job.rows.map((r) => this.extract(job.type, r, job.mapping, []));
    const options = job.options as ImportOptions;
    const stats = { created: 0, updated: 0, skipped: 0, failed: 0, stockLines: 0 };

    for (let i = 0; i < records.length; i += CHUNK) {
      const chunk = records.slice(i, i + CHUNK);
      for (const rec of chunk) {
        const plan = planByRow.get(rec.row);
        if (!plan || plan.action === 'SKIP') { stats.skipped++; continue; }
        const decision = decisions[String(rec.row)];
        if (plan.needsReview && decision === 'SKIP') { stats.skipped++; continue; }
        try {
          if (job.type === 'SUPPLIERS') await this.commitSupplier(ctx, job, rec, plan, options, stats);
          else if (job.type === 'CUSTOMERS') await this.commitCustomer(ctx, job, rec, plan, options, stats);
          else await this.commitProductRow(ctx, job, rec, plan, decision, options, stats);
        } catch (err: any) {
          stats.failed++;
          const message = err?.response?.message ?? err?.message ?? 'Erreur';
          issues.push({ row: rec.row, message: Array.isArray(message) ? message.join(', ') : String(message), level: 'error' });
          this.logger.warn(`Import ${job.id} row ${rec.row}: ${message}`);
        }
      }
    }

    job.status = ImportJobStatus.COMPLETED;
    job.finishedAt = new Date();
    job.result = { ...(job.result ?? {}), stats, issues: issues.slice(0, 5000), plans: undefined };
    job.rows = []; // free space: the source rows are no longer needed
    await this.jobs.save(job);
    return this.summary(job);
  }

  private async commitProductRow(
    ctx: PharmacyContext,
    job: ImportJobEntity,
    rec: Record<string, any>,
    plan: RowPlan,
    decision: ReviewDecision | undefined,
    options: ImportOptions,
    stats: Record<string, number>,
  ) {
    let productId = plan.targetId ?? null;

    if (!productId) {
      // Re-check: an earlier row of this file may have created it.
      productId = (await this.findProduct(ctx.clinicId, rec))?.id ?? null;
    }
    if (!productId) {
      const medicationId = plan.needsReview
        ? (decision && decision !== 'CUSTOM' && decision !== 'SKIP' ? decision : null)
        : plan.medicationId ?? null;
      productId = (await this.createProduct(ctx, rec, medicationId)).id;
      stats.created++;
    } else if (job.type === 'PRODUCTS' && options.updateExisting !== false) {
      await this.updateProduct(ctx, productId, rec);
      stats.updated++;
    } else if (job.type === 'PRODUCTS') {
      stats.skipped++;
    }

    if (job.type === 'STOCK_LOTS') {
      await this.applyStock(ctx, job, productId, rec, options.mode ?? 'SET');
      stats.stockLines++;
    }
  }

  private async createProduct(ctx: PharmacyContext, rec: Record<string, any>, medicationId: string | null) {
    const base = {
      legacyCode: rec.code ?? undefined,
      barcodes: rec.barcode ? [rec.barcode] : undefined,
      minStock: rec.minStock !== null && rec.minStock !== undefined ? Math.max(0, Math.round(rec.minStock)) : undefined,
      maxStock: rec.maxStock ? Math.round(rec.maxStock) : undefined,
      shelfLocation: rec.shelf ?? undefined,
      purchasePriceHT: rec.purchasePrice ?? undefined,
      ppa: rec.ppa ?? undefined,
      shp: rec.shp ?? undefined,
      tvaRate: rec.tva ?? undefined,
      tarifReference: rec.tarifReference ?? undefined,
      isChifa: rec.chifa ?? undefined,
    };
    try {
      if (medicationId) {
        return await this.products.create(ctx, stripUndefined({ ...base, medicationId }));
      }
      const hasPpa = rec.ppa !== null && rec.ppa !== undefined;
      return await this.products.create(ctx, stripUndefined({
        ...base,
        name: rec.name,
        dci: rec.dci ?? undefined,
        dosage: rec.dosage ?? undefined,
        form: rec.form ?? undefined,
        laboratory: rec.laboratory ?? undefined,
        family: (rec.family as ProductFamily) ?? ProductFamily.MEDICAMENT,
        priceMode: hasPpa ? PriceMode.PPA_SHP : PriceMode.MANUAL,
        salePrice: hasPpa ? undefined : rec.salePrice ?? undefined,
      }));
    } catch (err) {
      // Same medication already has a card (two file rows for one product): reuse it.
      if (err instanceof ConflictException && (err.getResponse() as any)?.productId) {
        return this.products.findOwned(ctx.clinicId, (err.getResponse() as any).productId);
      }
      throw err;
    }
  }

  private async updateProduct(ctx: PharmacyContext, productId: string, rec: Record<string, any>) {
    const dto = stripUndefined({
      legacyCode: rec.code ?? undefined,
      purchasePriceHT: rec.purchasePrice ?? undefined,
      ppa: rec.ppa ?? undefined,
      shp: rec.shp ?? undefined,
      tvaRate: rec.tva ?? undefined,
      tarifReference: rec.tarifReference ?? undefined,
      isChifa: rec.chifa ?? undefined,
      minStock: rec.minStock !== null && rec.minStock !== undefined ? Math.max(0, Math.round(rec.minStock)) : undefined,
      maxStock: rec.maxStock ? Math.round(rec.maxStock) : undefined,
      shelfLocation: rec.shelf ?? undefined,
    });
    if (Object.keys(dto).length) await this.products.update(ctx, productId, dto as any);
  }

  /** SET: lot quantity becomes the file quantity; ADD: file quantity is added. */
  private async applyStock(ctx: PharmacyContext, job: ImportJobEntity, productId: string, rec: Record<string, any>, mode: 'SET' | 'ADD') {
    const qty = Math.round(Number(rec.quantity) || 0);
    const batchNumber = (rec.batch ?? '').trim() || UNKNOWN_BATCH;
    const expiryDate = rec.expiry ?? null;
    const source = { type: MovementSourceType.IMPORT, id: job.id, number: `IMPORT L${rec.row}` };
    const unitCost = rec.purchasePrice ?? 0;

    await this.ledger.transaction(async (tx) => {
      const lot = await tx.manager.findOne(PharmacyLotEntity, {
        where: { clinicId: ctx.clinicId, productId, batchNumber, expiryDate: expiryDate ?? IsNull(), branchId: IsNull() },
      });
      const current = lot?.quantity ?? 0;
      const delta = mode === 'SET' ? qty - current : qty;
      if (delta > 0) {
        await this.ledger.in(tx, {
          clinicId: ctx.clinicId,
          userId: ctx.userId,
          type: MovementType.OPENING_BALANCE,
          source,
          productId,
          qty: delta,
          unitCost,
          lotId: lot?.id ?? null,
          newLot: lot ? undefined : { batchNumber, expiryDate, purchasePrice: unitCost, ppaOnBox: rec.ppa ?? null },
          reason: `Import ${job.fileName}`.slice(0, 255),
        });
      } else if (delta < 0 && lot) {
        await this.ledger.adjust(tx, {
          clinicId: ctx.clinicId,
          userId: ctx.userId,
          lotId: lot.id,
          delta,
          type: MovementType.ADJUSTMENT_OUT,
          reason: `Import ${job.fileName} (quantité du fichier)`.slice(0, 255),
          source,
        });
      }
    }, ctx.branchId);
  }

  private async commitSupplier(
    ctx: PharmacyContext,
    job: ImportJobEntity,
    rec: Record<string, any>,
    plan: RowPlan,
    options: ImportOptions,
    stats: Record<string, number>,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PharmacySupplierEntity);
      const fields = stripUndefined({
        name: rec.name ?? undefined,
        legacyCode: rec.code ?? undefined,
        contactName: rec.contactName ?? undefined,
        phone: rec.phone ?? undefined,
        email: rec.email ?? undefined,
        address: rec.address ?? undefined,
        wilaya: rec.wilaya ?? undefined,
        nif: rec.nif ?? undefined,
        rc: rec.rc ?? undefined,
        nis: rec.nis ?? undefined,
        art: rec.art ?? undefined,
      });
      let supplier = plan.targetId ? await repo.findOne({ where: { id: plan.targetId, clinicId: ctx.clinicId } }) : await this.findSupplier(ctx.clinicId, rec);
      if (!supplier) {
        supplier = await repo.save(repo.create({ ...fields, clinicId: ctx.clinicId, createdById: ctx.userId, updatedById: ctx.userId }));
        stats.created++;
      } else if (options.updateExisting !== false) {
        Object.assign(supplier, fields, { updatedById: ctx.userId });
        supplier = await repo.save(supplier);
        stats.updated++;
      } else {
        stats.skipped++;
      }

      const target = rec.balance;
      if (target !== null && target !== undefined) {
        const delta = (options.mode ?? 'SET') === 'SET' ? target - Number(supplier.balance) : target;
        if (Math.abs(delta) >= 0.01) {
          await this.supplierLedger.post(manager, {
            clinicId: ctx.clinicId,
            supplierId: supplier.id,
            type: Number(supplier.balance) === 0 && delta === target ? SupplierLedgerType.OPENING_BALANCE : SupplierLedgerType.ADJUSTMENT,
            amount: delta,
            userId: ctx.userId,
            source: { type: 'IMPORT', id: job.id, number: `IMPORT L${rec.row}` },
            note: `Solde importé (${job.fileName})`.slice(0, 255),
          });
        }
      }
    });
  }

  // ── Customers & credit balances ─────────────────────────────────────────

  private async planCustomer(clinicId: string, rec: Record<string, any>, issues: ImportRowIssue[]): Promise<RowPlan> {
    const row = rec.row as number;
    if (rec.balance !== null && rec.balance !== undefined && rec.balance < 0) {
      issues.push({ row, field: 'balance', value: rec.balance, message: 'Solde négatif ignoré (avance client non gérée)', level: 'warning' });
      rec.balance = null;
    }
    if (issues.some((i) => i.row === row && i.level === 'error')) return { row, action: 'SKIP', label: rec.name };
    const existing = await this.findCustomer(clinicId, rec);
    return existing ? { row, action: 'UPDATE', targetId: existing.id, label: rec.name } : { row, action: 'CREATE', label: rec.name };
  }

  /** Re-imports update instead of duplicating: legacy code first, then name + phone. */
  private async findCustomer(clinicId: string, rec: Record<string, any>) {
    const repo = this.dataSource.getRepository(CustomerAccountEntity);
    if (rec.code) {
      const a = await repo.findOne({ where: { clinicId, legacyCode: rec.code } });
      if (a) return a;
    }
    if (!rec.name) return null;
    const qb = repo.createQueryBuilder('a').where('a.clinic_id = :clinicId AND lower(a.name) = lower(:name)', { clinicId, name: rec.name });
    if (rec.phone) qb.andWhere(`regexp_replace(COALESCE(a.phone, ''), '\\D', '', 'g') = :phone`, { phone: String(rec.phone).replace(/\D/g, '') });
    return qb.getOne();
  }

  private async commitCustomer(
    ctx: PharmacyContext,
    job: ImportJobEntity,
    rec: Record<string, any>,
    plan: RowPlan,
    options: ImportOptions,
    stats: Record<string, number>,
  ) {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(CustomerAccountEntity);
      const fields = stripUndefined({
        name: rec.name ?? undefined,
        legacyCode: rec.code ?? undefined,
        phone: rec.phone ?? undefined,
        address: rec.address ?? undefined,
        nationalId: rec.nationalId ?? undefined,
        creditLimit: rec.creditLimit ?? undefined,
      });
      let account = plan.targetId ? await repo.findOne({ where: { id: plan.targetId, clinicId: ctx.clinicId } }) : await this.findCustomer(ctx.clinicId, rec);
      if (!account) {
        const settings = await manager.query(`SELECT default_credit_limit FROM pharmacy_settings WHERE clinic_id = $1`, [ctx.clinicId]);
        account = await repo.save(
          repo.create({
            ...fields,
            clinicId: ctx.clinicId,
            creditLimit: rec.creditLimit ?? Number(settings[0]?.default_credit_limit ?? 0),
            balance: 0,
            status: CustomerAccountStatus.ACTIVE,
          }),
        );
        stats.created++;
      } else if (options.updateExisting !== false) {
        Object.assign(account, fields);
        account = await repo.save(account);
        stats.updated++;
      } else {
        stats.skipped++;
      }

      // Balance through the credit ledger (the only writer of balances)
      const target = rec.balance;
      if (target !== null && target !== undefined) {
        const lock = await this.creditLedger.lockAccount(manager, ctx.clinicId, account.id);
        const delta = (options.mode ?? 'SET') === 'SET' ? target - Number(lock.balance) : target;
        if (Math.abs(delta) >= 0.01) {
          await this.creditLedger.post(manager, ctx, lock, {
            type: Number(lock.balance) === 0 && delta === target ? CreditEntryType.OPENING_BALANCE : CreditEntryType.ADJUSTMENT,
            amount: delta,
            reference: `IMPORT L${rec.row}`,
            note: `Solde importé (${job.fileName})`.slice(0, 255),
          });
        }
      }
    });
  }

  // ── Queries ─────────────────────────────────────────────────────────────

  async list(clinicId: string) {
    const jobs = await this.jobs.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
      take: 50,
      select: ['id', 'type', 'fileName', 'status', 'totalRows', 'result', 'createdAt', 'finishedAt'],
    });
    return jobs.map((j) => ({
      id: j.id,
      type: j.type,
      fileName: j.fileName,
      status: j.status,
      totalRows: j.totalRows,
      counts: j.result?.counts ?? null,
      stats: j.result?.stats ?? null,
      createdAt: j.createdAt,
      finishedAt: j.finishedAt,
    }));
  }

  async get(clinicId: string, id: string) {
    return this.summary(await this.getJob(clinicId, id));
  }

  async issuesExport(clinicId: string, id: string, format: 'csv' | 'xlsx' | 'pdf') {
    const job = await this.getJob(clinicId, id);
    const issues: ImportRowIssue[] = job.result?.issues ?? [];
    return buildExport(
      issues,
      [
        { header: 'Ligne', value: (i) => i.row },
        { header: 'Niveau', value: (i) => (i.level === 'error' ? 'Erreur' : 'Avertissement') },
        { header: 'Champ', value: (i) => i.field },
        { header: 'Valeur', value: (i) => (i.value === undefined ? null : String(i.value)) },
        { header: 'Message', value: (i) => i.message },
      ],
      `import-${job.fileName.replace(/\.[^.]+$/, '')}-erreurs`,
      format,
    );
  }

  async cancel(clinicId: string, id: string) {
    const job = await this.getJob(clinicId, id);
    if ([ImportJobStatus.IMPORTING, ImportJobStatus.COMPLETED].includes(job.status)) {
      throw new BadRequestException('This import cannot be cancelled');
    }
    job.status = ImportJobStatus.CANCELLED;
    job.rows = [];
    await this.jobs.save(job);
    return this.summary(job);
  }

  private async getJob(clinicId: string, id: string) {
    const job = await this.jobs.findOne({ where: { id, clinicId } });
    if (!job) throw new NotFoundException('Import not found');
    return job;
  }

  /** Public view of a job (no full row dump). */
  private summary(job: ImportJobEntity) {
    const fields = IMPORT_FIELDS[job.type].map((f) => ({ key: f.key, required: !!f.required }));
    const plans: RowPlan[] = job.result?.plans ?? [];
    return {
      id: job.id,
      type: job.type,
      fileName: job.fileName,
      status: job.status,
      totalRows: job.totalRows,
      headers: job.headers,
      fields,
      mapping: job.mapping,
      options: job.options,
      sample: (job.rows ?? []).slice(0, 15),
      counts: job.result?.counts ?? null,
      stats: job.result?.stats ?? null,
      issues: (job.result?.issues ?? []).slice(0, 200),
      issuesTotal: (job.result?.issues ?? []).length,
      reviews: plans.filter((p) => p.needsReview).slice(0, 500),
      createdAt: job.createdAt,
      finishedAt: job.finishedAt,
    };
  }
}

function dedupe(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((h) => {
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    return n === 1 ? h : `${h} (${n})`;
  });
}

/**
 * Same brand + same strength numbers (e.g. "1000", "500") is a confident match
 * even when the wording differs ("cp" vs "COMPRIME", "B/8"…). Exported for tests.
 */
export function boostedScore(score: number, brand: string, catalogBrand: string, text: string, label: string): number {
  const digits = (v: string) => new Set((v.match(/\d+(?:[.,]\d+)?/g) ?? []).map((d) => d.replace(',', '.')));
  const mine = digits(text);
  const theirs = digits(label);
  const sameBrand = brand.trim().toLowerCase() === String(catalogBrand ?? '').trim().toLowerCase();
  const strengthMatch = mine.size > 0 && [...theirs].some((d) => mine.has(d));
  const conflict = mine.size > 0 && theirs.size > 0 && !strengthMatch;
  let s = score;
  if (sameBrand && strengthMatch) s = Math.max(s, 0.9);
  else if (sameBrand && !conflict) s = Math.max(s, 0.6);
  if (conflict) s = Math.min(s, 0.5);
  return Math.round(s * 100) / 100;
}

function firstWord(s: string): string {
  return (s.trim().split(/\s+/)[0] ?? s).slice(0, 60);
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as T;
}
