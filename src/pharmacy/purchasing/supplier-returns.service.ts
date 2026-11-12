import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { MovementSourceType, MovementType } from '../stock/entity/pharmacy-stock-movement.entity';
import { PharmacyLotEntity } from '../products/entity/pharmacy-lot.entity';
import { PharmacySupplierEntity, SupplierLedgerType } from './entity/supplier.entity';
import { SupplierReturnEntity, SupplierReturnItemEntity, SupplierReturnStatus } from './entity/supplier-return.entity';
import { SupplierLedgerService } from './supplier-ledger.service';
import { SaveSupplierReturnDto, SupplierReturnQueryDto } from './dto/purchasing.dto';

@Injectable()
export class SupplierReturnsService {
  constructor(
    @InjectRepository(SupplierReturnEntity)
    private readonly returns: Repository<SupplierReturnEntity>,
    private readonly ledger: StockLedgerService,
    private readonly supplierLedger: SupplierLedgerService,
    private readonly sequences: PharmacySequenceService,
  ) {}

  async list(clinicId: string, q: SupplierReturnQueryDto) {
    const qb = this.returns
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.supplier', 's')
      .where('r.clinic_id = :clinicId AND r.deleted_at IS NULL', { clinicId });
    if (q.status) qb.andWhere('r.status = :status', { status: q.status });
    if (q.supplierId) qb.andWhere('r.supplier_id = :sid', { sid: q.supplierId });
    qb.orderBy('r.createdAt', 'DESC').addOrderBy('r.id', 'DESC');
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, total, page, limit };
  }

  async get(clinicId: string, id: string) {
    const r = await this.returns.findOne({
      where: { id, clinicId },
      relations: { supplier: true, items: { product: true, lot: true } },
    });
    if (!r) throw new NotFoundException('Supplier return not found');
    return r;
  }

  async create(ctx: PharmacyContext, dto: SaveSupplierReturnDto) {
    const id = await this.ledger.transaction(async ({ manager }) => {
      const supplier = await manager.findOne(PharmacySupplierEntity, { where: { id: dto.supplierId, clinicId: ctx.clinicId } });
      if (!supplier) throw new BadRequestException('Unknown supplier');
      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.SRET);
      const r = manager.create(SupplierReturnEntity, {
        clinicId: ctx.clinicId,
        number,
        supplierId: dto.supplierId,
        reason: dto.reason,
        creditNoteNumber: dto.creditNoteNumber ?? null,
        notes: dto.notes ?? null,
        status: SupplierReturnStatus.DRAFT,
        createdById: ctx.userId,
        updatedById: ctx.userId,
      });
      r.items = await this.buildItems(manager, ctx.clinicId, dto);
      r.total = round2(r.items.reduce((s, i) => s + i.lineTotal, 0));
      return (await manager.save(SupplierReturnEntity, r)).id;
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  async update(ctx: PharmacyContext, id: string, dto: SaveSupplierReturnDto) {
    await this.ledger.transaction(async ({ manager }) => {
      const r = await this.lockDraft(manager, ctx.clinicId, id);
      await manager.delete(SupplierReturnItemEntity, { returnId: id });
      const items = await this.buildItems(manager, ctx.clinicId, dto);
      Object.assign(r, {
        supplierId: dto.supplierId,
        reason: dto.reason,
        creditNoteNumber: dto.creditNoteNumber ?? null,
        notes: dto.notes ?? null,
        total: round2(items.reduce((s, i) => s + i.lineTotal, 0)),
        updatedById: ctx.userId,
      });
      await manager.save(SupplierReturnEntity, r);
      await manager.save(SupplierReturnItemEntity, items.map((i) => ({ ...i, returnId: id })));
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  async cancel(ctx: PharmacyContext, id: string) {
    await this.ledger.transaction(async ({ manager }) => {
      const r = await this.lockDraft(manager, ctx.clinicId, id);
      r.status = SupplierReturnStatus.CANCELLED;
      r.updatedById = ctx.userId;
      await manager.save(SupplierReturnEntity, r);
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  /** Removes the units from their lots (expired lots allowed) and credits the supplier. */
  async validate(ctx: PharmacyContext, id: string) {
    await this.ledger.transaction(async (tx) => {
      const { manager } = tx;
      const r = await this.lockDraft(manager, ctx.clinicId, id);
      const items = await manager.find(SupplierReturnItemEntity, { where: { returnId: id } });
      const source = { type: MovementSourceType.SUPPLIER_RETURN, id: r.id, number: r.number };
      for (const item of items) {
        // Returned goods are often expired: adjust() works on a specific lot regardless of expiry.
        await this.ledger.adjust(tx, {
          clinicId: ctx.clinicId,
          userId: ctx.userId,
          lotId: item.lotId,
          delta: -item.qty,
          type: MovementType.SUPPLIER_RETURN,
          reason: `Retour fournisseur ${r.number}`,
          source,
        });
      }
      r.status = SupplierReturnStatus.VALIDATED;
      r.validatedAt = new Date();
      r.validatedById = ctx.userId;
      r.updatedById = ctx.userId;
      await manager.save(SupplierReturnEntity, r);
      if (r.total > 0) {
        await this.supplierLedger.post(manager, {
          clinicId: ctx.clinicId,
          supplierId: r.supplierId,
          type: SupplierLedgerType.CREDIT_NOTE,
          amount: -r.total,
          userId: ctx.userId,
          reference: r.creditNoteNumber,
          source: { type: 'SUPPLIER_RETURN', id: r.id, number: r.number },
        });
      }
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  private async buildItems(manager: EntityManager, clinicId: string, dto: SaveSupplierReturnDto) {
    const lotIds = [...new Set(dto.items.map((i) => i.lotId))];
    if (lotIds.length !== dto.items.length) throw new BadRequestException('Each lot can appear only once');
    const lots = await manager.find(PharmacyLotEntity, { where: { id: In(lotIds), clinicId } });
    if (lots.length !== lotIds.length) throw new BadRequestException('Unknown lot in the return');
    const byId = new Map(lots.map((l) => [l.id, l]));
    return dto.items.map((i) => {
      const lot = byId.get(i.lotId)!;
      if (i.qty > lot.quantity - lot.reservedQty) {
        throw new BadRequestException(`Batch ${lot.batchNumber}: only ${lot.quantity - lot.reservedQty} available`);
      }
      const unitCost = Number(lot.purchasePrice) || 0;
      return manager.create(SupplierReturnItemEntity, {
        productId: lot.productId,
        lotId: lot.id,
        qty: i.qty,
        unitCost,
        lineTotal: round2(unitCost * i.qty),
      });
    });
  }

  private async lockDraft(manager: EntityManager, clinicId: string, id: string) {
    const r = await manager
      .getRepository(SupplierReturnEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :id AND r.clinic_id = :clinicId AND r.deleted_at IS NULL', { id, clinicId })
      .getOne();
    if (!r) throw new NotFoundException('Supplier return not found');
    if (r.status !== SupplierReturnStatus.DRAFT) throw new BadRequestException('Only draft returns can be changed');
    return r;
  }
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
