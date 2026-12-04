import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { stock_item_type, stock_movement_type, stock_status } from 'src/common/enum/all.enum';
import { StockLocationEntity } from './entity/stock_location.entity';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { ClinicStockMovementEntity } from './entity/clinic_stock_movement.entity';
import { ClinicMedicationStockEntity } from 'src/clinic_medication_stock/entity/clinic_medication_stock.entity';

type ItemType = 'SUPPLY' | 'MEDICATION';

const statusFor = (qty: number, threshold: number) =>
  qty <= 0 ? stock_status.OUT_OF_STOCK : qty <= (threshold ?? 0) ? stock_status.LOW_STOCK : stock_status.IN_STOCK;

/**
 * Clinic / hospital stock operations on top of supplies (clinic_stock) and medications
 * (clinic_medication_stock): locations (main store + service / ward stores), one list of
 * both kinds, the movements journal, reorder suggestions, transfers between locations and
 * FEFO withdrawal (first expiring first out) of a medication.
 */
@Injectable()
export class StockOpsService {
  constructor(private readonly dataSource: DataSource) {}

  // ── Locations ──────────────────────────────────────────────────────────

  async locations(branchId: string) {
    return this.dataSource.getRepository(StockLocationEntity).find({
      where: { branchId, isActive: true },
      order: { kind: 'ASC', name: 'ASC' },
    });
  }

  async createLocation(dto: { clinicId: string; branchId: string; name: string; kind?: 'SERVICE' | 'WARD'; serviceId?: string; wardId?: string }) {
    const name = String(dto.name ?? '').trim();
    if (!name) throw new BadRequestException('Name the location');
    const repo = this.dataSource.getRepository(StockLocationEntity);
    return repo.save(
      repo.create({
        clinicId: dto.clinicId,
        branchId: dto.branchId,
        name: name.slice(0, 120),
        kind: dto.kind === 'WARD' ? 'WARD' : 'SERVICE',
        serviceId: dto.serviceId ?? null,
        wardId: dto.wardId ?? null,
      }),
    );
  }

  async archiveLocation(id: string, branchId: string) {
    const repo = this.dataSource.getRepository(StockLocationEntity);
    const loc = await repo.findOne({ where: { id, branchId } });
    if (!loc) throw new NotFoundException('Location not found');
    const [{ n }] = await this.dataSource.query(
      `SELECT (SELECT COUNT(*) FROM clinic_stock WHERE location_id = $1 AND quantity > 0)
            + (SELECT COUNT(*) FROM clinic_medication_stock WHERE location_id = $1 AND quantity > 0) AS n`,
      [id],
    );
    if (Number(n) > 0) {
      throw new BadRequestException({ code: 'LOCATION_NOT_EMPTY', message: 'Move or use the stock of this location first' });
    }
    loc.isActive = false;
    return repo.save(loc);
  }

  // ── One list of supplies + medications ─────────────────────────────────

  async overview(branchId: string, locationId?: string | null) {
    const loc = locationId === 'MAIN' ? 'main' : locationId || null;
    const where = loc === 'main' ? 'AND s.location_id IS NULL' : loc ? 'AND s.location_id = $2' : '';
    const params: any[] = [branchId];
    if (loc && loc !== 'main') params.push(loc);
    const [supplies, meds] = await Promise.all([
      this.dataSource.query(
        `SELECT s.id, 'SUPPLY' AS "itemType", s."itemName" AS name, NULL AS dosage, s.quantity, s.unit, s.threshold,
                s.reorder_qty AS "reorderQty", s.status, s."unitCost" AS "unitCost", NULL AS "expiryDate", NULL AS "batchNumber",
                s.location_id AS "locationId", s."updatedAt" AS "updatedAt"
           FROM clinic_stock s WHERE s.branch_id = $1 ${where}`,
        params,
      ),
      this.dataSource.query(
        `SELECT s.id, 'MEDICATION' AS "itemType", COALESCE(NULLIF(s."customMedicationName", ''), m.nom_de_marque) AS name,
                COALESCE(s.dosage, m.dosage) AS dosage, s.quantity, s.unit, s.threshold, s.reorder_qty AS "reorderQty", s.status,
                s."unitCost" AS "unitCost", s."expiryDate" AS "expiryDate", s."batchNumber" AS "batchNumber",
                s.location_id AS "locationId", s."updatedAt" AS "updatedAt", s.medication_id AS "medicationId"
           FROM clinic_medication_stock s LEFT JOIN medication_catalog m ON m.id = s.medication_id
          WHERE s.branch_id = $1 ${where}`,
        params,
      ),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    return [...supplies, ...meds]
      .map((r: any) => ({
        ...r,
        quantity: Number(r.quantity) || 0,
        threshold: Number(r.threshold) || 0,
        unitCost: r.unitCost != null ? Number(r.unitCost) : null,
        expired: !!r.expiryDate && String(r.expiryDate).slice(0, 10) < today,
      }))
      .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
  }

  // ── Movements journal ──────────────────────────────────────────────────

  async movements(branchId: string, q: { from?: string; to?: string; itemType?: string; type?: string; page?: number }) {
    const params: any[] = [branchId];
    const cond: string[] = ['mv.branch_id = $1'];
    if (q.from) { params.push(q.from); cond.push(`mv."createdAt" >= $${params.length}::date`); }
    if (q.to) { params.push(q.to); cond.push(`mv."createdAt" < ($${params.length}::date + 1)`); }
    if (q.itemType === 'SUPPLY' || q.itemType === 'MEDICATION') { params.push(q.itemType); cond.push(`mv."itemType"::text = $${params.length}`); }
    if (q.type && ['RESTOCK', 'WITHDRAW', 'RETURN', 'ADJUSTMENT'].includes(q.type)) { params.push(q.type); cond.push(`mv.type::text = $${params.length}`); }
    const page = Math.max(1, Number(q.page) || 1);
    const size = 50;
    const rows = await this.dataSource.query(
      `SELECT mv.id, mv."itemType" AS "itemType", mv.item_id AS "itemId", mv.type, mv.quantity,
              mv."previousQuantity" AS "previousQuantity", mv."newQuantity" AS "newQuantity", mv.reason, mv.notes,
              mv."needsReturn" AS "needsReturn", mv."isReturned" AS "isReturned", mv."createdAt" AS "createdAt",
              COALESCE(cs."itemName", NULLIF(ms."customMedicationName", ''), mc.nom_de_marque) AS "itemName",
              NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), '') AS "byName",
              NULLIF(TRIM(CONCAT(ru."firstName", ' ', ru."lastName")), '') AS "toName"
         FROM clinic_stock_movement mv
         LEFT JOIN clinic_stock cs ON cs.id::text = mv.item_id::text AND mv."itemType"::text = 'SUPPLY'
         LEFT JOIN clinic_medication_stock ms ON ms.id::text = mv.item_id::text AND mv."itemType"::text = 'MEDICATION'
         LEFT JOIN medication_catalog mc ON mc.id = ms.medication_id
         LEFT JOIN "user" u ON u.id = mv.user_id
         LEFT JOIN "user" ru ON ru.id = mv.recipient_user_id
        WHERE ${cond.join(' AND ')}
        ORDER BY mv."createdAt" DESC
        LIMIT ${size + 1} OFFSET ${(page - 1) * size}`,
      params,
    );
    return { items: rows.slice(0, size), hasMore: rows.length > size, page };
  }

  // ── Reorder ────────────────────────────────────────────────────────────

  async reorder(branchId: string) {
    const items = await this.overview(branchId, null);
    return items
      .filter((i) => !i.expired && i.threshold > 0 && i.quantity <= i.threshold)
      .map((i) => ({
        ...i,
        suggestedQty: i.reorderQty && i.reorderQty > 0 ? i.reorderQty : Math.max(i.threshold * 2 - i.quantity, i.threshold),
      }));
  }

  // ── Transfer main store → service / ward (or back) ─────────────────────

  async transfer(userId: string, dto: { branchId: string; itemType: ItemType; itemId: string; quantity: number; toLocationId?: string | null; notes?: string }) {
    const qty = Math.floor(Number(dto.quantity));
    if (!(qty > 0)) throw new BadRequestException('quantity must be greater than zero');
    return this.dataSource.transaction(async (m) => {
      const isMed = dto.itemType === 'MEDICATION';
      const Repo: any = isMed ? ClinicMedicationStockEntity : ClinicStockEntity;
      const src: any = await m.getRepository(Repo).findOne({ where: { id: dto.itemId }, lock: { mode: 'pessimistic_write' } });
      if (!src || src.branchId !== dto.branchId) throw new NotFoundException('Item not found');
      const toLoc = dto.toLocationId || null;
      if ((src.locationId ?? null) === toLoc) throw new BadRequestException('Already in this location');
      if (toLoc) {
        const loc = await m.getRepository(StockLocationEntity).findOne({ where: { id: toLoc, isActive: true } });
        if (!loc || loc.branchId !== src.branchId) throw new BadRequestException('Unknown location');
      }
      if (src.quantity < qty) throw new BadRequestException({ code: 'INSUFFICIENT_STOCK', message: 'Not enough in stock' });

      // Same item at the destination (same name / medication + lot), else a copy of the line
      const match: any = isMed
        ? { branchId: src.branchId, locationId: toLoc as any, medicationId: src.medicationId ?? undefined, customMedicationName: src.medicationId ? undefined : src.customMedicationName, batchNumber: src.batchNumber ?? undefined }
        : { branchId: src.branchId, locationId: toLoc as any, itemName: src.itemName };
      Object.keys(match).forEach((k) => match[k] === undefined && delete match[k]);
      if (match.locationId === null) {
        const { IsNull } = await import('typeorm');
        match.locationId = IsNull();
      }
      let dst: any = await m.getRepository(Repo).findOne({ where: match, lock: { mode: 'pessimistic_write' } });
      if (!dst) {
        const { id, createdAt, updatedAt, ...copy } = src;
        dst = m.getRepository(Repo).create({ ...copy, locationId: toLoc, quantity: 0, status: stock_status.OUT_OF_STOCK });
        dst = await m.getRepository(Repo).save(dst);
      }
      const srcPrev = src.quantity;
      const dstPrev = dst.quantity;
      src.quantity = srcPrev - qty;
      src.status = statusFor(src.quantity, src.threshold);
      dst.quantity = dstPrev + qty;
      dst.status = statusFor(dst.quantity, dst.threshold);
      await m.getRepository(Repo).save([src, dst]);
      const itemType = isMed ? stock_item_type.MEDICATION : stock_item_type.SUPPLY;
      await this.logMovement(m, { clinicId: src.clinicId, branchId: src.branchId, itemType, itemId: src.id, type: stock_movement_type.WITHDRAW, quantity: qty, previousQuantity: srcPrev, newQuantity: src.quantity, userId, reason: 'TRANSFER', notes: dto.notes ?? null });
      await this.logMovement(m, { clinicId: dst.clinicId, branchId: dst.branchId, itemType, itemId: dst.id, type: stock_movement_type.RESTOCK, quantity: qty, previousQuantity: dstPrev, newQuantity: dst.quantity, userId, reason: 'TRANSFER', notes: dto.notes ?? null });
      return { from: { id: src.id, quantity: src.quantity }, to: { id: dst.id, quantity: dst.quantity } };
    });
  }

  // ── FEFO withdrawal of a medication ────────────────────────────────────

  /** Takes `quantity` of one medication from its lots, the first expiring first (expired lots skipped). */
  async fefoWithdraw(userId: string, dto: { branchId: string; locationId?: string | null; medicationId?: string; name?: string; quantity: number; reason?: string; recipientUserId?: string; notes?: string }) {
    let left = Math.floor(Number(dto.quantity));
    if (!(left > 0)) throw new BadRequestException('quantity must be greater than zero');
    if (!dto.medicationId && !dto.name?.trim()) throw new BadRequestException('Choose the medication');
    return this.dataSource.transaction(async (m) => {
      const params: any[] = [dto.branchId];
      let cond = '';
      if (dto.medicationId) { params.push(dto.medicationId); cond += ` AND s.medication_id = $${params.length}`; }
      else { params.push(dto.name!.trim()); cond += ` AND LOWER(s."customMedicationName") = LOWER($${params.length})`; }
      if (dto.locationId) { params.push(dto.locationId); cond += ` AND s.location_id = $${params.length}`; }
      else cond += ' AND s.location_id IS NULL';
      const lots: Array<{ id: string }> = await m.query(
        `SELECT s.id FROM clinic_medication_stock s
          WHERE s.branch_id = $1 ${cond} AND s.quantity > 0 AND (s."expiryDate" IS NULL OR s."expiryDate" >= CURRENT_DATE)
          ORDER BY s."expiryDate" ASC NULLS LAST, s."createdAt" ASC
          FOR UPDATE`,
        params,
      );
      const repo = m.getRepository(ClinicMedicationStockEntity);
      const taken: Array<{ id: string; batchNumber: string | null; expiryDate: any; quantity: number }> = [];
      for (const { id } of lots) {
        if (left <= 0) break;
        const lot: any = await repo.findOne({ where: { id } });
        const take = Math.min(lot.quantity, left);
        const prev = lot.quantity;
        lot.quantity = prev - take;
        lot.status = statusFor(lot.quantity, lot.threshold);
        await repo.save(lot);
        await this.logMovement(m, {
          clinicId: lot.clinicId, branchId: lot.branchId, itemType: stock_item_type.MEDICATION, itemId: lot.id,
          type: stock_movement_type.WITHDRAW, quantity: take, previousQuantity: prev, newQuantity: lot.quantity,
          userId, recipientUserId: dto.recipientUserId ?? null, reason: dto.reason ?? 'FEFO', notes: dto.notes ?? null,
        });
        taken.push({ id: lot.id, batchNumber: lot.batchNumber ?? null, expiryDate: lot.expiryDate ?? null, quantity: take });
        left -= take;
      }
      if (left > 0) throw new BadRequestException({ code: 'INSUFFICIENT_STOCK', message: 'Not enough valid stock (expired lots are not used)' });
      return { taken };
    });
  }

  private logMovement(m: EntityManager, data: Partial<ClinicStockMovementEntity> & Record<string, any>) {
    const repo = m.getRepository(ClinicStockMovementEntity);
    return repo.save(repo.create(data as any));
  }
}
