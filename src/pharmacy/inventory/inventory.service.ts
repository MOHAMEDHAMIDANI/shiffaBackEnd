import { BadRequestException, ForbiddenException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { PharmacyContext, requireBranch } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { MovementSourceType, MovementType } from '../stock/entity/pharmacy-stock-movement.entity';
import { PharmacyProductEntity } from '../products/entity/pharmacy-product.entity';
import { LotStatus, PharmacyLotEntity } from '../products/entity/pharmacy-lot.entity';
import { lineValue, lineVariance, needsRecount, appendCountHistory } from './inventory-math';
import { FreezeMode, InventoryCountEntity, InventorySessionEntity, InventoryStatus, InventoryType } from './entity/inventory.entity';
import { CountDto, CreateInventoryDto, InventoryLinesQueryDto, ValidateInventoryDto } from './dto/inventory.dto';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const OPEN = [InventoryStatus.COUNTING, InventoryStatus.REVIEW];
/** Movements that change a lot's quantity (not reservations / audit rows). */
const QTY_MOVEMENTS = `type NOT IN ('RESERVATION', 'RELEASE', 'LOT_CORRECTION')`;

/** Physical inventory (plan step 14). */
@Injectable()
export class InventoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sequences: PharmacySequenceService,
    private readonly settings: PharmacySettingsService,
    private readonly ledger: StockLedgerService,
  ) {}

  // ── Sessions ───────────────────────────────────────────────────────────

  async list(ctx: PharmacyContext) {
    return this.dataSource.getRepository(InventorySessionEntity).find({
      where: { clinicId: ctx.clinicId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}) },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  /** The session blocking sales right now, if any (banner on POS / Stock / Dispensing). */
  async active(ctx: PharmacyContext) {
    return this.dataSource.getRepository(InventorySessionEntity).find({
      where: { clinicId: ctx.clinicId, status: In(OPEN) },
      order: { createdAt: 'DESC' },
    });
  }

  async get(ctx: PharmacyContext, id: string) {
    const s = await this.dataSource.getRepository(InventorySessionEntity).findOne({ where: { id, clinicId: ctx.clinicId } });
    if (!s) throw new NotFoundException('Inventory not found');
    return s;
  }

  async create(ctx: PharmacyContext, dto: CreateInventoryDto) {
    const scope = dto.scope ?? {};
    if (dto.type === InventoryType.PARTIAL_LOCATION && !scope.locations?.length) throw new BadRequestException('Choose at least one shelf location');
    if (dto.type === InventoryType.PARTIAL_FAMILY && !scope.families?.length) throw new BadRequestException('Choose at least one family');
    if (dto.type === InventoryType.PARTIAL_PRODUCTS && !scope.productIds?.length) throw new BadRequestException('Choose at least one product');
    const id = await this.dataSource.transaction(async (manager) => {
      const s = await manager.save(
        manager.create(InventorySessionEntity, {
          clinicId: ctx.clinicId,
          branchId: requireBranch(ctx),
          number: await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.INV),
          type: dto.type,
          scope,
          // A full count blocks sales by default (usually done after closing)
          freezeMode: dto.freezeMode ?? (dto.type === InventoryType.FULL ? FreezeMode.BLOCK_SALES : FreezeMode.ALLOW_SALES_WITH_DELTA),
          status: InventoryStatus.DRAFT,
          label: dto.label?.trim() || null,
          createdById: ctx.userId,
        }),
      );
      return s.id;
    });
    return this.get(ctx, id);
  }

  /** Snapshot of every in-scope lot (expected quantity) → COUNTING. */
  async start(ctx: PharmacyContext, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const s = await this.lock(manager, ctx, id);
      if (s.status !== InventoryStatus.DRAFT) throw new BadRequestException('This inventory has already started');
      const products = await this.scopeProducts(manager, ctx.clinicId, s);
      if (!products.length) throw new BadRequestException({ code: 'EMPTY_SCOPE', message: 'No product matches this inventory' });
      const lots = await manager.getRepository(PharmacyLotEntity).find({
        where: {
          clinicId: ctx.clinicId,
          ...(s.branchId ? { branchId: s.branchId } : {}),
          productId: In(products.map((p) => p.id)),
          status: In([LotStatus.ACTIVE, LotStatus.QUARANTINE, LotStatus.EXHAUSTED, LotStatus.EXPIRED]),
        },
      });
      const byProduct = new Map(products.map((p) => [p.id, p]));
      const rows = lots
        .filter((l) => l.quantity !== 0)
        .map((l) => {
          const p = byProduct.get(l.productId)!;
          return manager.create(InventoryCountEntity, {
            sessionId: s.id,
            productId: p.id,
            productName: p.name,
            shelfLocation: p.shelfLocation ?? null,
            lotId: l.id,
            batchNumber: l.batchNumber,
            expiryDate: l.expiryDate,
            expectedQty: l.quantity,
            unitCost: Number(l.purchasePrice) || Number(p.averageCost) || 0,
          });
        });
      // Products in scope with no stock still get a line, so a found box can be counted
      for (const p of products) {
        if (!rows.some((r) => r.productId === p.id)) {
          rows.push(manager.create(InventoryCountEntity, { sessionId: s.id, productId: p.id, productName: p.name, shelfLocation: p.shelfLocation ?? null, lotId: null, expectedQty: 0, unitCost: Number(p.averageCost) || 0 }));
        }
      }
      for (let i = 0; i < rows.length; i += 500) await manager.save(rows.slice(i, i + 500));
      s.status = InventoryStatus.COUNTING;
      s.startedAt = new Date();
      s.startedById = ctx.userId;
      s.lineCount = rows.length;
      s.expectedValue = rows.reduce((sum, r) => sum + Math.round(lineValue(r.expectedQty, r.unitCost) * 100), 0) / 100;
      await manager.save(s);
    });
    return this.get(ctx, id);
  }

  /** Counting: the last value wins, earlier values are kept in the note. */
  async count(ctx: PharmacyContext, id: string, dto: CountDto) {
    return this.dataSource.transaction(async (manager) => {
      const s = await this.lock(manager, ctx, id, false);
      if (!OPEN.includes(s.status)) throw new BadRequestException('This inventory is not being counted');
      const repo = manager.getRepository(InventoryCountEntity);
      let line: InventoryCountEntity | null = null;
      if (dto.lotId) {
        line = await repo.findOne({ where: { sessionId: id, lotId: dto.lotId } });
        if (!line) {
          // A known lot outside the snapshot (e.g. quantity was 0): add it if the product is in scope
          const lot = await manager.findOne(PharmacyLotEntity, { where: { id: dto.lotId, clinicId: ctx.clinicId, productId: dto.productId } });
          if (!lot) throw new BadRequestException('Unknown lot for this product');
          line = await this.newLine(manager, ctx, s, dto.productId, { lotId: lot.id, batchNumber: lot.batchNumber, expiryDate: lot.expiryDate, unitCost: Number(lot.purchasePrice) });
        }
      } else {
        const batch = dto.batchNumber?.trim() || null;
        // Same batch counted again, or the product's placeholder line
        line =
          (batch ? await repo.findOne({ where: { sessionId: id, productId: dto.productId, batchNumber: batch, lotId: IsNull() } }) : null) ??
          (await repo.findOne({ where: { sessionId: id, productId: dto.productId, lotId: IsNull(), expectedQty: 0, countedQty: IsNull() } })) ??
          (await this.newLine(manager, ctx, s, dto.productId, { lotId: null, batchNumber: batch, expiryDate: dto.expiryDate ?? null, unitCost: null }));
        if (batch) line.batchNumber = batch;
        if (dto.expiryDate) line.expiryDate = dto.expiryDate;
      }
      if (line.productId !== dto.productId) throw new BadRequestException('Lot and product do not match');
      line.note = appendCountHistory(line.note, line.countedQty, dto.countedQty, ctx.userId.slice(0, 8));
      if (dto.note?.trim()) line.note = `${line.note ? `${line.note} | ` : ''}${dto.note.trim()}`.slice(-500);
      line.countedQty = dto.countedQty;
      line.countedById = ctx.userId;
      line.countedAt = new Date();
      line.needsRecount = false;
      await repo.save(line);
      s.linesCounted = await repo.count({ where: { sessionId: id, countedQty: Not(IsNull()) } });
      await manager.save(s);
      return line;
    });
  }

  async lines(ctx: PharmacyContext, id: string, q: InventoryLinesQueryDto) {
    await this.get(ctx, id);
    const page = q.page ?? 1;
    const qb = this.dataSource.getRepository(InventoryCountEntity).createQueryBuilder('c').where('c.sessionId = :id', { id });
    if (q.filter === 'counted') qb.andWhere('c.countedQty IS NOT NULL');
    if (q.filter === 'uncounted') qb.andWhere('c.countedQty IS NULL');
    if (q.filter === 'variance') qb.andWhere('c.varianceQty <> 0');
    if (q.filter === 'recount') qb.andWhere('c.needsRecount = true');
    if (q.location) qb.andWhere('c.shelfLocation = :loc', { loc: q.location });
    const term = q.q?.trim();
    if (term) qb.andWhere(new Brackets((w) => w.where('c.productName ILIKE :t', { t: `%${term}%` }).orWhere('c.batchNumber ILIKE :t', { t: `%${term}%` })));
    const [items, total] = await qb
      .orderBy('c.shelfLocation', 'ASC', 'NULLS LAST')
      .addOrderBy('c.productName', 'ASC')
      .addOrderBy('c.expiryDate', 'ASC', 'NULLS LAST')
      .addOrderBy('c.id', 'ASC')
      .skip((page - 1) * 100)
      .take(100)
      .getManyAndCount();
    const locations: Array<{ location: string }> = await this.dataSource.query(
      `SELECT DISTINCT shelf_location AS location FROM pharmacy_inventory_count WHERE session_id = $1 AND shelf_location IS NOT NULL ORDER BY 1`,
      [id],
    );
    return { items, total, page, limit: 100, locations: locations.map((l) => l.location) };
  }

  /** Computes variances (with stock moved since the snapshot) and flags recounts → REVIEW. */
  async review(ctx: PharmacyContext, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const s = await this.lock(manager, ctx, id);
      if (!OPEN.includes(s.status)) throw new BadRequestException('This inventory is not being counted');
      const settings = await this.settings.get(ctx.clinicId);
      await this.computeVariances(manager, s, 'KEEP', Number(settings.inventoryRecountThreshold) || 0);
      s.status = InventoryStatus.REVIEW;
      await manager.save(s);
    });
    return this.get(ctx, id);
  }

  /** Back to counting (e.g. to recount flagged lines). */
  async resume(ctx: PharmacyContext, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const s = await this.lock(manager, ctx, id);
      if (s.status !== InventoryStatus.REVIEW) throw new BadRequestException('Only an inventory in review can go back to counting');
      s.status = InventoryStatus.COUNTING;
      await manager.save(s);
    });
    return this.get(ctx, id);
  }

  /** Writes the INVENTORY gains/losses to the stock ledger and closes the count. */
  async validate(ctx: PharmacyContext, id: string, dto: ValidateInventoryDto) {
    if (!ctx.isOwner && ctx.role !== 'PHARMACIST') throw new ForbiddenException('Only a pharmacist can validate an inventory');
    await this.ledger.transaction(async (tx) => {
      const { manager } = tx;
      const s = await this.lock(manager, ctx, id);
      if (s.status !== InventoryStatus.REVIEW) throw new BadRequestException('Review the inventory before validating it');
      // Gains / losses go to the counted branch
      tx.branchId = s.branchId ?? tx.branchId;
      const lines = await this.computeVariances(manager, s, dto.uncounted, 0);
      const source = { type: MovementSourceType.INVENTORY, id: s.id, number: s.number };
      const reason = `Inventaire ${s.number}`;
      for (const l of lines) {
        if (!l.varianceQty) continue;
        if (l.lotId) {
          await this.ledger.adjust(tx, {
            clinicId: ctx.clinicId,
            userId: ctx.userId,
            lotId: l.lotId,
            delta: l.varianceQty,
            type: l.varianceQty > 0 ? MovementType.INVENTORY_GAIN : MovementType.INVENTORY_LOSS,
            reason,
            source,
          });
        } else if (l.varianceQty > 0) {
          // A lot found on the shelf
          const lot = await this.ledger.in(tx, {
            clinicId: ctx.clinicId,
            userId: ctx.userId,
            type: MovementType.INVENTORY_GAIN,
            source,
            productId: l.productId,
            qty: l.varianceQty,
            unitCost: Number(l.unitCost) || 0,
            newLot: { batchNumber: l.batchNumber, expiryDate: l.expiryDate, purchasePrice: Number(l.unitCost) || 0 },
            reason,
          });
          l.lotId = lot.id;
          await manager.save(l);
        }
      }
      s.status = InventoryStatus.VALIDATED;
      s.validatedAt = new Date();
      s.validatedById = ctx.userId;
      await manager.save(s);
    }, ctx.branchId);
    return this.get(ctx, id);
  }

  async cancel(ctx: PharmacyContext, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const s = await this.lock(manager, ctx, id);
      if (![InventoryStatus.DRAFT, ...OPEN].includes(s.status)) throw new BadRequestException('This inventory is already closed');
      s.status = InventoryStatus.CANCELLED;
      await manager.save(s);
    });
    return this.get(ctx, id);
  }

  // ── Documents ──────────────────────────────────────────────────────────

  async varianceExport(ctx: PharmacyContext, id: string, format: 'csv' | 'xlsx' | 'pdf') {
    const s = await this.get(ctx, id);
    const lines = await this.dataSource.getRepository(InventoryCountEntity).find({ where: { sessionId: id }, order: { shelfLocation: 'ASC', productName: 'ASC' } });
    return buildExport(
      lines,
      [
        { header: 'Emplacement', value: (l) => l.shelfLocation },
        { header: 'Produit', value: (l) => l.productName },
        { header: 'Lot', value: (l) => l.batchNumber },
        { header: 'Péremption', value: (l) => l.expiryDate },
        { header: 'Théorique', value: (l) => l.expectedQty },
        { header: 'Mouvements pendant le comptage', value: (l) => l.movementsSinceSnapshot },
        { header: 'Compté', value: (l) => l.countedQty },
        { header: 'Écart', value: (l) => l.varianceQty },
        { header: 'Coût unitaire', value: (l) => Number(l.unitCost) },
        { header: "Valeur de l'écart", value: (l) => Number(l.varianceValue) },
        { header: 'Historique', value: (l) => l.note },
      ],
      `inventaire-${s.number}`,
      format,
    );
  }

  /** "sheet": paper count sheet (no expected quantities); "valuation": valued inventory. */
  async pdf(ctx: PharmacyContext, id: string, kind: 'sheet' | 'valuation'): Promise<StreamableFile> {
    const s = await this.get(ctx, id);
    const lines = await this.dataSource.getRepository(InventoryCountEntity).find({ where: { sessionId: id }, order: { shelfLocation: 'ASC', productName: 'ASC', expiryDate: 'ASC' } });
    const [clinic] = await this.dataSource.query(`SELECT name FROM clinic WHERE id = $1`, [ctx.clinicId]);
    const doc = embedFonts(new PDFDocument({ size: 'A4', margin: 36 }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    const navy = '#272A37';
    const W = doc.page.width - 72;

    const title = kind === 'sheet' ? "FEUILLE D'INVENTAIRE" : 'ÉTAT VALORISÉ DE L’INVENTAIRE';
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(14).text(san(clinic?.name ?? 'Pharmacie'), 36, 36);
    doc.fontSize(12).text(san(title), 36, 36, { width: W, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor('#6B7280').text(san(`${s.number} · ${fmtDate(s.startedAt ?? s.createdAt)}${s.label ? ` · ${s.label}` : ''}`), { width: W, align: 'right' });

    const cols =
      kind === 'sheet'
        ? [
            { label: 'Empl.', w: 60, align: 'left' as const },
            { label: 'Produit', w: 230, align: 'left' as const },
            { label: 'Lot', w: 90, align: 'left' as const },
            { label: 'Péremption', w: 70, align: 'left' as const },
            { label: 'Quantité comptée', w: 73, align: 'right' as const },
          ]
        : [
            { label: 'Produit', w: 200, align: 'left' as const },
            { label: 'Lot', w: 80, align: 'left' as const },
            { label: 'Qté', w: 50, align: 'right' as const },
            { label: 'Coût unit.', w: 70, align: 'right' as const },
            { label: 'Valeur', w: 70, align: 'right' as const },
            { label: 'Écart', w: 53, align: 'right' as const },
          ];
    const xs: number[] = [];
    cols.reduce((x, c) => (xs.push(x), x + c.w), 36);
    let y = 90;
    const header = () => {
      doc.rect(36, y, W, 18).fill('#F4F7FD');
      doc.font('Helvetica-Bold').fontSize(8).fillColor(navy);
      cols.forEach((c, i) => doc.text(san(c.label), xs[i]! + 4, y + 5, { width: c.w - 8, align: c.align }));
      y += 22;
    };
    header();
    doc.font('Helvetica').fontSize(8.5).fillColor('#111827');
    let totalCents = 0;
    for (const l of lines) {
      if (y > doc.page.height - 70) { doc.addPage(); y = 36; header(); doc.font('Helvetica').fontSize(8.5).fillColor('#111827'); }
      const qty = l.countedQty ?? l.expectedQty;
      const value = lineValue(qty, l.unitCost);
      totalCents += Math.round(value * 100);
      const values =
        kind === 'sheet'
          ? [l.shelfLocation ?? '', l.productName, l.batchNumber ?? '', l.expiryDate ? fmtDate(l.expiryDate) : '', '__________']
          : [l.productName, l.batchNumber ?? '', String(qty), money(l.unitCost), money(value), l.varianceQty ? String(l.varianceQty) : ''];
      values.forEach((v, i) => doc.text(san(v), xs[i]! + 4, y, { width: cols[i]!.w - 8, align: cols[i]!.align, lineBreak: false, ellipsis: true }));
      y += kind === 'sheet' ? 18 : 14;
      doc.moveTo(36, y - 3).lineTo(36 + W, y - 3).strokeColor('#F3F4F6').stroke();
    }
    if (kind === 'valuation') {
      y += 8;
      doc.font('Helvetica-Bold').fontSize(10).fillColor(navy).text(san(`Valeur totale : ${money(totalCents / 100)} DA · Écart : ${money(s.varianceValue)} DA`), 36, y, { width: W, align: 'right' });
    } else {
      y += 16;
      doc.font('Helvetica').fontSize(9).fillColor('#6B7280').text('Compté par : ______________________    Date : ____________    Signature : ______________', 36, y);
    }
    doc.end();
    const buffer = await done;
    return new StreamableFile(buffer, { type: 'application/pdf', disposition: `inline; filename="${s.number}-${kind}.pdf"` });
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async lock(manager: EntityManager, ctx: PharmacyContext, id: string, forUpdate = true) {
    const qb = manager.getRepository(InventorySessionEntity).createQueryBuilder('s').where('s.id = :id AND s.clinicId = :clinicId', { id, clinicId: ctx.clinicId });
    if (forUpdate) qb.setLock('pessimistic_write');
    const s = await qb.getOne();
    if (!s) throw new NotFoundException('Inventory not found');
    return s;
  }

  private async scopeProducts(manager: EntityManager, clinicId: string, s: InventorySessionEntity) {
    const qb = manager
      .getRepository(PharmacyProductEntity)
      .createQueryBuilder('p')
      .where('p.clinicId = :clinicId', { clinicId });
    const scope = s.scope ?? {};
    if (s.type === InventoryType.PARTIAL_LOCATION) qb.andWhere('p.shelfLocation IN (:...loc)', { loc: scope.locations });
    if (s.type === InventoryType.PARTIAL_FAMILY) qb.andWhere('p.family IN (:...fam)', { fam: scope.families });
    if (s.type === InventoryType.PARTIAL_PRODUCTS) qb.andWhere('p.id IN (:...ids)', { ids: scope.productIds });
    if (s.type === InventoryType.PSYCHOTROPES) qb.andWhere('p.isPsychotrope = true');
    return qb.getMany();
  }

  private async newLine(
    manager: EntityManager,
    ctx: PharmacyContext,
    s: InventorySessionEntity,
    productId: string,
    l: { lotId: string | null; batchNumber: string | null; expiryDate: string | null; unitCost: number | null },
  ) {
    const products = await this.scopeProducts(manager, ctx.clinicId, s);
    const p = products.find((x) => x.id === productId);
    if (!p) throw new BadRequestException({ code: 'OUT_OF_SCOPE', message: 'This product is not part of this inventory' });
    const line = await manager.save(
      manager.create(InventoryCountEntity, {
        sessionId: s.id,
        productId: p.id,
        productName: p.name,
        shelfLocation: p.shelfLocation ?? null,
        lotId: l.lotId,
        batchNumber: l.batchNumber,
        expiryDate: l.expiryDate,
        expectedQty: 0,
        unitCost: l.unitCost ?? (Number(p.averageCost) || 0),
      }),
    );
    s.lineCount += 1;
    return line;
  }

  /** Variance per line + session totals. Recount flags only when threshold > 0. */
  private async computeVariances(manager: EntityManager, s: InventorySessionEntity, uncounted: 'KEEP' | 'ZERO', threshold: number) {
    const lines = await manager.find(InventoryCountEntity, { where: { sessionId: s.id } });
    const moves = new Map<string, number>();
    if (s.freezeMode === FreezeMode.ALLOW_SALES_WITH_DELTA && s.startedAt) {
      const lotIds = lines.map((l) => l.lotId).filter(Boolean) as string[];
      if (lotIds.length) {
        const rows: Array<{ lot_id: string; delta: string }> = await manager.query(
          `SELECT lot_id, SUM(qty_delta) AS delta FROM pharmacy_stock_movement
            WHERE lot_id = ANY($1::uuid[]) AND created_at > $2 AND ${QTY_MOVEMENTS}
              AND NOT (source_type = 'INVENTORY' AND source_id = $3)
            GROUP BY lot_id`,
          [lotIds, s.startedAt, s.id],
        );
        for (const r of rows) moves.set(r.lot_id, Number(r.delta));
      }
    }
    let expected = 0;
    let counted = 0;
    let variance = 0;
    let withVariance = 0;
    let countedLines = 0;
    for (const l of lines) {
      l.movementsSinceSnapshot = l.lotId ? moves.get(l.lotId) ?? 0 : 0;
      l.varianceQty = lineVariance(l.expectedQty, l.movementsSinceSnapshot, l.countedQty, uncounted);
      l.varianceValue = lineValue(l.varianceQty, l.unitCost);
      l.needsRecount = l.countedQty !== null && needsRecount(l.varianceQty, threshold);
      expected += Math.round(lineValue(l.expectedQty + l.movementsSinceSnapshot, l.unitCost) * 100);
      counted += Math.round(lineValue(l.expectedQty + l.movementsSinceSnapshot + l.varianceQty, l.unitCost) * 100);
      variance += Math.round(l.varianceValue * 100);
      if (l.varianceQty) withVariance++;
      if (l.countedQty !== null) countedLines++;
    }
    for (let i = 0; i < lines.length; i += 500) await manager.save(lines.slice(i, i + 500));
    s.expectedValue = expected / 100;
    s.countedValue = counted / 100;
    s.varianceValue = variance / 100;
    s.linesWithVariance = withVariance;
    s.linesCounted = countedLines;
    s.lineCount = lines.length;
    return lines;
  }
}

function fmtDate(d: Date | string) {
  const x = new Date(d);
  return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`;
}
function money(n: number | string) {
  return (Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ');
}
