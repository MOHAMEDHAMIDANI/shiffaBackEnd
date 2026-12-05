import { BadRequestException, ForbiddenException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { Brackets, DataSource } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { CashService } from '../cash/cash.service';
import { CashMethod, CashMovementType } from '../cash/entity/cash.entity';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { CreditLedgerService, cents } from './credit-ledger.service';
import { allocateFifo, creditAging } from './credits-math';
import { CreditEntryType, CreditLedgerEntryEntity, CustomerAccountEntity, CustomerAccountStatus } from './entity/credit.entity';
import { AccountQueryDto, CreateAccountDto, CreditAdjustDto, CreditPaymentDto, LedgerQueryDto, UpdateAccountDto } from './dto/credits.dto';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

/** Customer credit accounts — carnet de crédit (plan step 13). */
@Injectable()
export class CreditsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ledger: CreditLedgerService,
    private readonly cash: CashService,
    private readonly settings: PharmacySettingsService,
  ) {}

  async list(ctx: PharmacyContext, q: AccountQueryDto) {
    const qb = this.dataSource.getRepository(CustomerAccountEntity).createQueryBuilder('a').where('a.clinicId = :clinicId', { clinicId: ctx.clinicId });
    const term = q.q?.trim();
    if (term) {
      qb.andWhere(new Brackets((w) => w.where('a.name ILIKE :t', { t: `%${term}%` }).orWhere('a.phone ILIKE :t', { t: `%${term}%` }).orWhere('a.legacyCode = :exact', { exact: term })));
    }
    if (q.filter === 'debtors') qb.andWhere('a.balance > 0');
    if (q.filter === 'over_limit') qb.andWhere('a.balance > a.creditLimit');
    if (q.filter === 'blocked') qb.andWhere('a.status = :st', { st: CustomerAccountStatus.BLOCKED });
    qb.orderBy('a.balance', 'DESC').addOrderBy('a.name', 'ASC').addOrderBy('a.id', 'ASC');
    if (q.format) {
      const rows = await qb.take(20000).getMany();
      return buildExport(
        rows,
        [
          { header: 'Client', value: (r) => r.name },
          { header: 'Téléphone', value: (r) => r.phone },
          { header: 'Solde dû', value: (r) => Number(r.balance) },
          { header: 'Plafond', value: (r) => Number(r.creditLimit) },
          { header: 'Statut', value: (r) => r.status },
          { header: 'Dernier achat', value: (r) => r.lastPurchaseAt },
          { header: 'Dernier paiement', value: (r) => r.lastPaymentAt },
          { header: 'Code ancien logiciel', value: (r) => r.legacyCode },
        ],
        `credits-clients-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    const page = q.page ?? 1;
    const [items, total] = await qb.skip((page - 1) * 30).take(30).getManyAndCount();
    return { items, total, page, limit: 30 };
  }

  async get(ctx: PharmacyContext, id: string) {
    const account = await this.dataSource.getRepository(CustomerAccountEntity).findOne({ where: { id, clinicId: ctx.clinicId } });
    if (!account) throw new NotFoundException('Customer account not found');
    return account;
  }

  async create(ctx: PharmacyContext, dto: CreateAccountDto) {
    const settings = await this.settings.get(ctx.clinicId);
    const id = await this.dataSource.transaction(async (manager) => {
      let userId: string | null = null;
      if (dto.patientId) {
        const [p] = await manager.query(`SELECT user_id FROM patient WHERE id = $1`, [dto.patientId]);
        if (!p) throw new BadRequestException('Unknown patient');
        userId = p.user_id ?? null;
      }
      const account = await manager.save(
        manager.create(CustomerAccountEntity, {
          clinicId: ctx.clinicId,
          patientId: dto.patientId ?? null,
          userId,
          name: dto.name.trim(),
          phone: dto.phone?.trim() || null,
          address: dto.address?.trim() || null,
          nationalId: dto.nationalId?.trim() || null,
          creditLimit: dto.creditLimit ?? Number(settings.defaultCreditLimit),
          balance: 0,
          status: CustomerAccountStatus.ACTIVE,
          notes: dto.notes?.trim() || null,
        }),
      );
      if (dto.openingBalance && dto.openingBalance > 0) {
        await this.ledger.post(manager, ctx, account, { type: CreditEntryType.OPENING_BALANCE, amount: dto.openingBalance, note: 'Solde repris' });
      }
      return account.id;
    });
    return this.get(ctx, id);
  }

  async update(ctx: PharmacyContext, id: string, dto: UpdateAccountDto) {
    const account = await this.get(ctx, id);
    if (dto.openingBalance !== undefined) throw new BadRequestException('Use an adjustment to change the balance');
    for (const k of ['name', 'phone', 'address', 'nationalId', 'notes'] as const) {
      if (dto[k] !== undefined) (account as any)[k] = String(dto[k]).trim() || (k === 'name' ? account.name : null);
    }
    if (dto.creditLimit !== undefined) account.creditLimit = dto.creditLimit;
    if (dto.status !== undefined) account.status = dto.status;
    return this.dataSource.getRepository(CustomerAccountEntity).save(account);
  }

  async entries(ctx: PharmacyContext, id: string, q: LedgerQueryDto) {
    await this.get(ctx, id);
    const page = q.page ?? 1;
    const [items, total] = await this.dataSource.getRepository(CreditLedgerEntryEntity).findAndCount({
      where: { accountId: id, clinicId: ctx.clinicId },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * 50,
      take: 50,
    });
    return { items, total, page, limit: 50 };
  }

  /** Credit sales not yet covered by payments/returns/adjustments (FIFO). */
  async unpaidSales(ctx: PharmacyContext, id: string) {
    const account = await this.get(ctx, id);
    const entries = await this.dataSource.getRepository(CreditLedgerEntryEntity).find({ where: { accountId: id } });
    const debits = entries.filter((e) => Number(e.amount) > 0);
    const reductions = entries.filter((e) => Number(e.amount) < 0).reduce((s, e) => s - cents(e.amount), 0);
    const alloc = allocateFifo(debits.map((e) => ({ id: e.id, amountCents: cents(e.amount), date: e.createdAt })), reductions);
    const byId = new Map(debits.map((e) => [e.id, e]));
    return {
      balance: Number(account.balance),
      items: alloc
        .filter((a) => a.outstandingCents > 0)
        .map((a) => {
          const e = byId.get(a.id)!;
          return { entryId: e.id, saleId: e.saleId, saleNumber: e.saleNumber, type: e.type, date: e.createdAt, amount: a.amountCents / 100, outstanding: a.outstandingCents / 100, aging: creditAging(e.createdAt) };
        }),
    };
  }

  /** Repayment: lowers the balance and enters the cashier's open session. */
  async pay(ctx: PharmacyContext, id: string, dto: CreditPaymentDto) {
    await this.dataSource.transaction(async (manager) => {
      const account = await this.ledger.lockAccount(manager, ctx.clinicId, id);
      if (cents(dto.amount) > cents(account.balance)) {
        throw new BadRequestException({ code: 'OVERPAYMENT', message: `The customer owes ${Number(account.balance)} DA` });
      }
      const session = await this.cash.findOpenSession(manager, ctx.clinicId, ctx.userId);
      if (!session) throw new BadRequestException({ code: 'CASH_SESSION_REQUIRED', message: 'Open your cash register to take a payment' });
      await this.ledger.post(manager, ctx, account, {
        type: CreditEntryType.CREDIT_PAYMENT,
        amount: -dto.amount,
        paymentMethod: dto.method,
        cashSessionId: session.id,
        reference: dto.reference?.trim() || null,
      });
      await this.cash.recordMovement(manager, {
        clinicId: ctx.clinicId,
        sessionId: session.id,
        type: CashMovementType.CREDIT_PAYMENT,
        method: dto.method as CashMethod,
        amount: dto.amount,
        userId: ctx.userId,
        label: `Règlement crédit ${account.name}`.slice(0, 120),
        source: { type: 'CREDIT_PAYMENT', id: account.id, number: null },
      });
    });
    return this.get(ctx, id);
  }

  /** Correction or write-off (owner only, with a reason). */
  async adjust(ctx: PharmacyContext, id: string, dto: CreditAdjustDto) {
    if (!ctx.isOwner) throw new ForbiddenException('Only the owner can adjust or write off a customer balance');
    await this.dataSource.transaction(async (manager) => {
      const account = await this.ledger.lockAccount(manager, ctx.clinicId, id);
      if (dto.writeOff && (dto.amount >= 0 || cents(-dto.amount) > cents(account.balance))) {
        throw new BadRequestException('A write-off must be negative and at most the balance');
      }
      await this.ledger.post(manager, ctx, account, {
        type: dto.writeOff ? CreditEntryType.WRITE_OFF : CreditEntryType.ADJUSTMENT,
        amount: dto.amount,
        note: dto.reason.trim(),
      });
    });
    return this.get(ctx, id);
  }

  async summary(ctx: PharmacyContext) {
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(SUM(balance) FILTER (WHERE balance > 0), 0) AS receivable,
              COUNT(*) FILTER (WHERE balance > 0)::int AS debtors,
              COUNT(*) FILTER (WHERE balance > credit_limit)::int AS over_limit
         FROM pharmacy_customer_account WHERE clinic_id = $1`,
      [ctx.clinicId],
    );
    const [paid] = await this.dataSource.query(
      `SELECT COALESCE(-SUM(amount), 0) AS total FROM pharmacy_credit_entry
        WHERE clinic_id = $1 AND type = 'CREDIT_PAYMENT' AND created_at >= date_trunc('month', CURRENT_DATE)`,
      [ctx.clinicId],
    );
    return {
      receivable: Number(row?.receivable ?? 0),
      debtors: Number(row?.debtors ?? 0),
      overLimit: Number(row?.over_limit ?? 0),
      collectedThisMonth: Number(paid?.total ?? 0),
    };
  }

  /** Relevé de compte (statement) PDF. */
  async statement(ctx: PharmacyContext, id: string): Promise<StreamableFile> {
    const account = await this.get(ctx, id);
    const entries = await this.dataSource.getRepository(CreditLedgerEntryEntity).find({ where: { accountId: id }, order: { createdAt: 'ASC', id: 'ASC' }, take: 2000 });
    const [clinic] = await this.dataSource.query(
      `SELECT c.name, b.address, b.wilaya, b."phoneNumber" AS phone FROM clinic c
         LEFT JOIN LATERAL (SELECT address, wilaya, "phoneNumber" FROM clinic_branch WHERE clinic_id = c.id ORDER BY "isMainBranch" DESC LIMIT 1) b ON true
        WHERE c.id = $1`,
      [ctx.clinicId],
    );
    const doc = embedFonts(new PDFDocument({ size: 'A4', margin: 40 }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    const navy = '#272A37';
    const muted = '#6B7280';
    const W = doc.page.width - 80;

    doc.fillColor(navy).font('Helvetica-Bold').fontSize(15).text(san(clinic?.name ?? 'Pharmacie'), 40, 40);
    doc.font('Helvetica').fontSize(9).fillColor(muted);
    if (clinic?.address) doc.text(san([clinic.address, clinic.wilaya].filter(Boolean).join(', ')));
    if (clinic?.phone) doc.text(san(`Tél. ${clinic.phone}`));
    doc.font('Helvetica-Bold').fontSize(14).fillColor(navy).text('RELEVÉ DE COMPTE', 40, 40, { width: W, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor(muted).text(san(`Édité le ${fmtDate(new Date())}`), { width: W, align: 'right' });

    let y = 120;
    doc.roundedRect(40, y, W, 48, 8).strokeColor('#E4E8F0').stroke();
    doc.font('Helvetica-Bold').fontSize(11).fillColor(navy).text(san(account.name), 52, y + 10);
    doc.font('Helvetica').fontSize(9).fillColor(muted).text(san([account.phone, account.address].filter(Boolean).join(' · ')), 52, y + 27, { width: W - 200 });
    doc.font('Helvetica-Bold').fontSize(12).fillColor(navy).text(san(`Solde dû : ${money(account.balance)} DA`), 40, y + 17, { width: W - 12, align: 'right' });

    y += 68;
    const cols = [
      { label: 'Date', x: 40, w: 75, align: 'left' as const },
      { label: 'Opération', x: 115, w: 200, align: 'left' as const },
      { label: 'Débit', x: 315, w: 80, align: 'right' as const },
      { label: 'Crédit', x: 395, w: 80, align: 'right' as const },
      { label: 'Solde', x: 475, w: 80, align: 'right' as const },
    ];
    const header = () => {
      doc.rect(40, y, W, 20).fill('#F4F7FD');
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(navy);
      cols.forEach((c) => doc.text(c.label, c.x + 5, y + 6, { width: c.w - 10, align: c.align }));
      y += 24;
    };
    header();
    doc.font('Helvetica').fontSize(8.5).fillColor('#111827');
    for (const e of entries) {
      if (y > doc.page.height - 70) { doc.addPage(); y = 40; header(); doc.font('Helvetica').fontSize(8.5).fillColor('#111827'); }
      const amount = Number(e.amount);
      const label = `${ENTRY_LABEL[e.type] ?? e.type}${e.saleNumber ? ` ${e.saleNumber}` : ''}${e.note ? ` — ${e.note}` : ''}`;
      doc.text(fmtDate(e.createdAt), cols[0]!.x + 5, y, { width: cols[0]!.w - 10 });
      doc.text(san(label), cols[1]!.x + 5, y, { width: cols[1]!.w - 10, lineBreak: false, ellipsis: true });
      doc.text(amount > 0 ? money(amount) : '', cols[2]!.x + 5, y, { width: cols[2]!.w - 10, align: 'right' });
      doc.text(amount < 0 ? money(-amount) : '', cols[3]!.x + 5, y, { width: cols[3]!.w - 10, align: 'right' });
      doc.text(money(e.runningBalance), cols[4]!.x + 5, y, { width: cols[4]!.w - 10, align: 'right' });
      y += 15;
      doc.moveTo(40, y - 2).lineTo(40 + W, y - 2).strokeColor('#F3F4F6').stroke();
    }
    doc.end();
    const buffer = await done;
    return new StreamableFile(buffer, { type: 'application/pdf', disposition: `inline; filename="releve-${account.id.slice(0, 8)}.pdf"` });
  }

  // ── Patient side ───────────────────────────────────────────────────────

  /** A Shiffa patient's balance in each pharmacy that shows it (settings.showCreditToPatient). */
  async patientBalances(userId: string) {
    return this.dataSource.query(
      `SELECT a.id, a.clinic_id AS "pharmacyId", c.name AS "pharmacyName", a.balance::float AS balance,
              a.credit_limit::float AS "creditLimit", a.last_purchase_at AS "lastPurchaseAt", a.last_payment_at AS "lastPaymentAt"
         FROM pharmacy_customer_account a
         JOIN clinic c ON c.id = a.clinic_id
         JOIN pharmacy_settings s ON s.clinic_id = a.clinic_id AND s.show_credit_to_patient
        WHERE (a.user_id = $1 OR a.patient_id IN (SELECT id FROM patient WHERE user_id = $1))
        ORDER BY a.balance DESC`,
      [userId],
    );
  }

  /** Used by the POS customer picker. */
  async search(ctx: PharmacyContext, term: string) {
    const res = await this.list(ctx, { q: term, page: 1 });
    return (res as { items: CustomerAccountEntity[] }).items.slice(0, 10);
  }
}

const ENTRY_LABEL: Record<string, string> = {
  DEBIT_SALE: 'Achat à crédit',
  CREDIT_PAYMENT: 'Règlement',
  CREDIT_RETURN: 'Retour / annulation',
  ADJUSTMENT: 'Ajustement',
  OPENING_BALANCE: 'Solde repris',
  WRITE_OFF: 'Abandon de créance',
};
function fmtDate(d: Date | string) {
  const x = new Date(d);
  return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`;
}
function money(n: number | string) {
  return (Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ');
}
