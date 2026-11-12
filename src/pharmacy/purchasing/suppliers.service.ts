import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, Repository } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import {
  PharmacySupplierEntity,
  SupplierLedgerEntryEntity,
  SupplierLedgerType,
  SupplierPaymentMethod,
} from './entity/supplier.entity';
import { CashService } from '../cash/cash.service';
import { CashMethod, CashMovementType } from '../cash/entity/cash.entity';
import { SupplierLedgerService } from './supplier-ledger.service';
import { CreateSupplierDto, SupplierPaymentDto, SupplierQueryDto, UpdateSupplierDto } from './dto/purchasing.dto';

@Injectable()
export class SuppliersService {
  constructor(
    @InjectRepository(PharmacySupplierEntity)
    private readonly suppliers: Repository<PharmacySupplierEntity>,
    @InjectRepository(SupplierLedgerEntryEntity)
    private readonly ledgerEntries: Repository<SupplierLedgerEntryEntity>,
    private readonly ledger: SupplierLedgerService,
    private readonly dataSource: DataSource,
    private readonly cash: CashService,
  ) {}

  async list(clinicId: string, q: SupplierQueryDto) {
    const qb = this.suppliers
      .createQueryBuilder('s')
      .where('s.clinic_id = :clinicId AND s.deleted_at IS NULL', { clinicId });
    if (q.q?.trim()) {
      const like = `%${q.q.trim()}%`;
      qb.andWhere(
        new Brackets((w) =>
          w.where('s.name ILIKE :like', { like })
            .orWhere('s.contact_name ILIKE :like')
            .orWhere('s.phone ILIKE :like')
            .orWhere('s.nif ILIKE :like'),
        ),
      );
    }
    if (q.active !== undefined) qb.andWhere('s.is_active = :active', { active: q.active });
    if (q.withBalance) qb.andWhere('s.balance <> 0');
    qb.orderBy('s.isActive', 'DESC').addOrderBy('s.name', 'ASC');
    const rows = await qb.getMany();

    if (q.format) {
      return buildExport(
        rows,
        [
          { header: 'Fournisseur', value: (r) => r.name },
          { header: 'Type', value: (r) => r.type },
          { header: 'Contact', value: (r) => r.contactName },
          { header: 'Téléphone', value: (r) => r.phone },
          { header: 'Email', value: (r) => r.email },
          { header: 'Adresse', value: (r) => [r.address, r.commune, r.wilaya].filter(Boolean).join(', ') },
          { header: 'NIF', value: (r) => r.nif },
          { header: 'RC', value: (r) => r.rc },
          { header: 'NIS', value: (r) => r.nis },
          { header: 'ART', value: (r) => r.art },
          { header: 'Délai de paiement (j)', value: (r) => r.paymentTermsDays },
          { header: 'Solde dû', value: (r) => r.balance },
          { header: 'Actif', value: (r) => (r.isActive ? 'Oui' : 'Non') },
        ],
        `fournisseurs-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    return rows;
  }

  async get(clinicId: string, id: string) {
    const supplier = await this.suppliers.findOne({ where: { id, clinicId } });
    if (!supplier) throw new NotFoundException('Supplier not found');
    return supplier;
  }

  async create(ctx: PharmacyContext, dto: CreateSupplierDto) {
    await this.assertUniqueName(ctx.clinicId, dto.name);
    return this.suppliers.save(
      this.suppliers.create({ ...dto, name: dto.name.trim(), clinicId: ctx.clinicId, createdById: ctx.userId, updatedById: ctx.userId }),
    );
  }

  async update(ctx: PharmacyContext, id: string, dto: UpdateSupplierDto) {
    const supplier = await this.get(ctx.clinicId, id);
    if (dto.name && dto.name.trim().toLowerCase() !== supplier.name.toLowerCase()) {
      await this.assertUniqueName(ctx.clinicId, dto.name, id);
    }
    // The balance is never edited directly: use payments / adjustments.
    const { ...safe } = dto as Record<string, unknown>;
    delete safe.balance;
    Object.assign(supplier, safe, { updatedById: ctx.userId });
    return this.suppliers.save(supplier);
  }

  async remove(ctx: PharmacyContext, id: string) {
    const supplier = await this.get(ctx.clinicId, id);
    const [{ used }] = await this.dataSource.query(
      `SELECT (EXISTS (SELECT 1 FROM pharmacy_purchase_order WHERE supplier_id = $1)
            OR EXISTS (SELECT 1 FROM pharmacy_goods_receipt WHERE supplier_id = $1)) AS used`,
      [id],
    );
    if (used) {
      // Keep history: deactivate instead of deleting.
      supplier.isActive = false;
      supplier.updatedById = ctx.userId;
      await this.suppliers.save(supplier);
      return { deleted: false, deactivated: true };
    }
    if (Math.abs(supplier.balance) > 0.001) throw new BadRequestException('Settle the supplier balance before deleting');
    await this.suppliers.softDelete({ id, clinicId: ctx.clinicId });
    return { deleted: true, deactivated: false };
  }

  async ledgerOf(clinicId: string, id: string) {
    await this.get(clinicId, id);
    const entries = await this.ledgerEntries.find({
      where: { clinicId, supplierId: id },
      order: { createdAt: 'DESC' },
      take: 500,
    });
    return entries;
  }

  async addPayment(ctx: PharmacyContext, id: string, dto: SupplierPaymentDto) {
    const supplier = await this.get(ctx.clinicId, id);
    return this.dataSource.transaction(async (manager) => {
      const entry = await this.ledger.post(manager, {
        clinicId: ctx.clinicId,
        supplierId: id,
        type: SupplierLedgerType.PAYMENT,
        amount: -Math.abs(dto.amount),
        method: dto.method,
        reference: dto.reference ?? null,
        entryDate: dto.date,
        note: dto.note ?? null,
        userId: ctx.userId,
      });
      // Paid in cash from the till: record it in the cashier's open session.
      // (Without an open session the payment is assumed to come from the safe.)
      if (dto.method === SupplierPaymentMethod.CASH) {
        const session = await this.cash.findOpenSession(manager, ctx.clinicId, ctx.userId);
        if (session) {
          await this.cash.recordMovement(manager, {
            clinicId: ctx.clinicId,
            sessionId: session.id,
            type: CashMovementType.SUPPLIER_PAYMENT,
            method: CashMethod.CASH,
            amount: -Math.abs(dto.amount),
            userId: ctx.userId,
            label: `Paiement ${supplier.name}`.slice(0, 255),
            source: { type: 'SUPPLIER_PAYMENT', id: entry.id },
          });
        }
      }
      return entry;
    });
  }

  /** Purchases by month (last 12), top products, open orders. */
  async stats(clinicId: string, id: string) {
    await this.get(clinicId, id);
    const [monthly, topProducts, open] = await Promise.all([
      this.dataSource.query(
        `SELECT to_char(date_trunc('month', receipt_date), 'YYYY-MM') AS month, SUM(total_ttc)::numeric(14,2) AS total
           FROM pharmacy_goods_receipt
          WHERE clinic_id = $1 AND supplier_id = $2 AND status = 'VALIDATED'
            AND receipt_date >= date_trunc('month', CURRENT_DATE) - interval '11 months'
          GROUP BY 1 ORDER BY 1`,
        [clinicId, id],
      ),
      this.dataSource.query(
        `SELECT p.id, p.name, SUM(i.qty_received + i.qty_free)::int AS qty, SUM(i.line_total_ht)::numeric(14,2) AS total
           FROM pharmacy_goods_receipt_item i
           JOIN pharmacy_goods_receipt r ON r.id = i.receipt_id
           JOIN pharmacy_product p ON p.id = i.product_id
          WHERE r.clinic_id = $1 AND r.supplier_id = $2 AND r.status = 'VALIDATED'
          GROUP BY p.id, p.name ORDER BY total DESC LIMIT 10`,
        [clinicId, id],
      ),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS count FROM pharmacy_purchase_order
          WHERE clinic_id = $1 AND supplier_id = $2 AND status IN ('SENT','PARTIALLY_RECEIVED') AND deleted_at IS NULL`,
        [clinicId, id],
      ),
    ]);
    return {
      monthly: monthly.map((r: any) => ({ month: r.month, total: Number(r.total) })),
      topProducts: topProducts.map((r: any) => ({ ...r, total: Number(r.total) })),
      openOrders: Number(open[0]?.count ?? 0),
    };
  }

  private async assertUniqueName(clinicId: string, name: string, exceptId?: string) {
    const qb = this.suppliers
      .createQueryBuilder('s')
      .where('s.clinic_id = :clinicId AND s.deleted_at IS NULL AND lower(s.name) = lower(:name)', { clinicId, name: name.trim() });
    if (exceptId) qb.andWhere('s.id <> :exceptId', { exceptId });
    const clash = await qb.getOne();
    if (clash) throw new ConflictException({ message: 'A supplier with this name already exists', supplierId: clash.id });
  }
}
