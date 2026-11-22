import { Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  PharmacySupplierEntity,
  SupplierLedgerEntryEntity,
  SupplierLedgerType,
  SupplierPaymentMethod,
} from './entity/supplier.entity';

/**
 * Only writer of supplier balances. Runs inside the caller's transaction,
 * row-locks the supplier and appends a ledger entry with the running balance.
 * amount: + the pharmacy owes more (invoice) / − owes less (payment, credit note).
 */
@Injectable()
export class SupplierLedgerService {
  async post(
    manager: EntityManager,
    e: {
      clinicId: string;
      supplierId: string;
      type: SupplierLedgerType;
      amount: number;
      userId: string | null;
      method?: SupplierPaymentMethod | null;
      reference?: string | null;
      entryDate?: string;
      source?: { type: string; id?: string | null; number?: string | null };
      note?: string | null;
    },
  ): Promise<SupplierLedgerEntryEntity> {
    const supplier = await manager
      .getRepository(PharmacySupplierEntity)
      .createQueryBuilder('s')
      .setLock('pessimistic_write')
      .where('s.id = :id AND s.clinic_id = :clinicId', { id: e.supplierId, clinicId: e.clinicId })
      .getOne();
    if (!supplier) throw new NotFoundException('Supplier not found');

    const balanceCents = Math.round(Number(supplier.balance) * 100) + Math.round(e.amount * 100);
    supplier.balance = balanceCents / 100;
    await manager.save(PharmacySupplierEntity, supplier);

    return manager.save(
      SupplierLedgerEntryEntity,
      manager.create(SupplierLedgerEntryEntity, {
        clinicId: e.clinicId,
        supplierId: e.supplierId,
        type: e.type,
        amount: Math.round(e.amount * 100) / 100,
        runningBalance: supplier.balance,
        method: e.method ?? null,
        reference: e.reference ?? null,
        entryDate: e.entryDate ?? new Date().toISOString().slice(0, 10),
        sourceType: e.source?.type ?? null,
        sourceId: e.source?.id ?? null,
        sourceNumber: e.source?.number ?? null,
        note: e.note ?? null,
        userId: e.userId,
      }),
    );
  }
}
