import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { checkCreditLimit } from './credits-math';
import { CreditEntryType, CreditLedgerEntryEntity, CustomerAccountEntity, CustomerAccountStatus } from './entity/credit.entity';

export interface CreditPosting {
  type: CreditEntryType;
  /** + the customer owes more, − owes less */
  amount: number;
  saleId?: string | null;
  saleNumber?: string | null;
  returnId?: string | null;
  paymentMethod?: string | null;
  cashSessionId?: string | null;
  reference?: string | null;
  note?: string | null;
}

/**
 * The only writer of customer balances (plan step 13): locks the account,
 * appends a ledger entry with the running balance and updates the account,
 * inside the caller's transaction.
 */
@Injectable()
export class CreditLedgerService {
  async lockAccount(manager: EntityManager, clinicId: string, accountId: string): Promise<CustomerAccountEntity> {
    const account = await manager
      .getRepository(CustomerAccountEntity)
      .createQueryBuilder('a')
      .setLock('pessimistic_write')
      .where('a.id = :id AND a.clinicId = :clinicId', { id: accountId, clinicId })
      .getOne();
    if (!account) throw new NotFoundException('Customer account not found');
    return account;
  }

  /**
   * Checks a new credit sale against the account status and limit. Over the
   * limit needs the owner or a pharmacist and a reason (stored on the entry).
   */
  assertCanCharge(ctx: PharmacyContext, account: CustomerAccountEntity, amount: number, overrideReason?: string | null) {
    if (account.status !== CustomerAccountStatus.ACTIVE) {
      throw new BadRequestException({ code: 'ACCOUNT_BLOCKED', message: `${account.name}: credit is blocked for this customer` });
    }
    const check = checkCreditLimit(cents(account.balance), cents(amount), cents(account.creditLimit));
    if (check.ok) return null;
    const available = (check as Extract<typeof check, { ok: false }>).available;
    if (!overrideReason?.trim()) {
      throw new BadRequestException({ code: 'CREDIT_LIMIT', message: `Credit limit reached (available ${available} DA)`, available });
    }
    if (!ctx.isOwner && ctx.role !== 'PHARMACIST') throw new ForbiddenException('Only a pharmacist can go over the credit limit');
    return `Dépassement de plafond : ${overrideReason.trim()}`.slice(0, 255);
  }

  async post(manager: EntityManager, ctx: PharmacyContext, account: CustomerAccountEntity, p: CreditPosting): Promise<CreditLedgerEntryEntity> {
    const amountCents = cents(p.amount);
    if (!amountCents) throw new BadRequestException('Amount must not be zero');
    const running = cents(account.balance) + amountCents;
    const entry = await manager.save(
      manager.create(CreditLedgerEntryEntity, {
        clinicId: account.clinicId,
        accountId: account.id,
        type: p.type,
        amount: amountCents / 100,
        runningBalance: running / 100,
        saleId: p.saleId ?? null,
        saleNumber: p.saleNumber ?? null,
        returnId: p.returnId ?? null,
        paymentMethod: p.paymentMethod ?? null,
        cashSessionId: p.cashSessionId ?? null,
        reference: p.reference ?? null,
        note: p.note ?? null,
        userId: ctx.userId,
      }),
    );
    account.balance = running / 100;
    if (p.type === CreditEntryType.DEBIT_SALE) account.lastPurchaseAt = new Date();
    if (p.type === CreditEntryType.CREDIT_PAYMENT) account.lastPaymentAt = new Date();
    await manager.save(account);
    return entry;
  }
}

export const cents = (n: number | string | null | undefined) => Math.round((Number(n) || 0) * 100);
