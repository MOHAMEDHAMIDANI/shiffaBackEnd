import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Like, Repository } from 'typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { InvoiceEntity } from './entity/invoice.entity';
import { InvoiceItemEntity } from './entity/invoice_item.entity';
import { PriceListEntity } from './entity/price_list.entity';
import { BillingPaymentEntity } from './entity/payment.entity';
import { CorporateAccountEntity } from './entity/corporate_account.entity';
import { PatientInsuranceEntity } from './entity/patient_insurance.entity';
import { InsurancePlanEntity } from './entity/insurance_plan.entity';
import { InsuranceProviderEntity } from './entity/insurance_provider.entity';
import { InvoiceSequenceEntity } from './entity/invoice_sequence.entity';
import { RefundEntity } from './entity/refund.entity';
import {
  invoice_status,
  payment_method,
  payment_status,
  TaxType,
  refund_status,
} from 'src/common/enum/all.enum';
import {
  CreateInvoiceDto,
  UpdateInvoiceDto,
  AddInvoiceItemDto,
  RecordPaymentDto,
  CreatePriceListDto,
  CreateInsuranceProviderDto,
  CreateInsurancePlanDto,
  CreateCorporateAccountDto,
  CreateRefundDto,
  ApproveRefundDto,
  UpdatePriceListDto,
  CollectDto,
  PaymentLineDto,
} from './dto/billing.dto';
import { actByCode, normalizeActName } from './acts-catalog/acts-catalog';

/** Money is compared in cents: 0.1 + 0.2 never makes an invoice "unpaid". */
export const cents = (n: number | string | null | undefined) => Math.round(Number(n || 0) * 100);

/** Invoice statuses that can take a payment. */
const PAYABLE = [invoice_status.FINALIZED, invoice_status.PARTIALLY_PAID, invoice_status.OVERDUE];
/** Payment statuses whose amount counts as received (refunds are subtracted separately). */
const RECEIVED = [payment_status.COMPLETED, payment_status.REFUNDED, payment_status.PARTIALLY_REFUNDED];
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  NotificationChannel,
  ancillary_order_type,
} from 'src/common/enum/all.enum';
import { StorageService } from 'src/storage/storage.service';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { PatientEntity } from 'src/patient/entity/patient.entity';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    @InjectRepository(InvoiceEntity)
    private readonly invoiceRepo: Repository<InvoiceEntity>,
    @InjectRepository(InvoiceItemEntity)
    private readonly itemRepo: Repository<InvoiceItemEntity>,
    @InjectRepository(PriceListEntity)
    private readonly priceListRepo: Repository<PriceListEntity>,
    @InjectRepository(BillingPaymentEntity)
    private readonly paymentRepo: Repository<BillingPaymentEntity>,
    @InjectRepository(CorporateAccountEntity)
    private readonly corporateRepo: Repository<CorporateAccountEntity>,
    @InjectRepository(PatientInsuranceEntity)
    private readonly patientInsuranceRepo: Repository<PatientInsuranceEntity>,
    @InjectRepository(InsurancePlanEntity)
    private readonly insurancePlanRepo: Repository<InsurancePlanEntity>,
    @InjectRepository(InsuranceProviderEntity)
    private readonly providerRepo: Repository<InsuranceProviderEntity>,
    @InjectRepository(InvoiceSequenceEntity)
    private readonly sequenceRepo: Repository<InvoiceSequenceEntity>,
    @InjectRepository(RefundEntity)
    private readonly refundRepo: Repository<RefundEntity>,
    @InjectRepository(AncillaryOrderEntity)
    private readonly orderRepo: Repository<AncillaryOrderEntity>,
    private readonly eventEmitter: EventEmitter2,
    private readonly storageService: StorageService,
  ) {}

  // ─── Auto-draft invoice when visit completes ──────────────────────────────

  @OnEvent('visit.completed')
  async handleVisitCompleted(payload: { visit: any; clinicId: string }) {
    try {
      const { visit, clinicId } = payload;
      const existing = await this.invoiceRepo.findOne({
        where: { visitId: visit.id, clinicId },
      });
      if (existing) return; // Already has an invoice

      const invoice = this.invoiceRepo.create({
        clinicId,
        patientId: visit.patientId,
        visitId: visit.id,
        branchId: visit.branchId,
        status: invoice_status.DRAFT,
        currency: 'DZD',
        subtotal: 0,
        discountPct: 0,
        discountAmount: 0,
        insuranceCoverage: 0,
        totalAmount: 0,
        paidAmount: 0,
        taxType: TaxType.EXEMPT,
        taxRate: 0,
        isTaxExempt: true,
        doctorId: visit.doctorId,
        createdById: visit.updatedById,
        updatedById: visit.updatedById,
      });
      const saved = await this.invoiceRepo.save(invoice);

      const notificationPayload = {
        eventName: 'billing.invoice.generated',
        invoiceId: saved.id,
        patientId: saved.patientId,
        clinicId,
        channels: [NotificationChannel.IN_APP],
        context: {
          invoiceAmount: String(saved.totalAmount),
          dueDate: saved.dueDate ? saved.dueDate.toDateString() : 'N/A',
        },
      };
      this.eventEmitter.emit('billing.invoice.generated', notificationPayload);
      this.logger.log(`Auto-drafted invoice ${saved.id} for visit ${visit.id}`);
    } catch (err) {
      this.logger.error(
        'Failed to auto-draft invoice for completed visit',
        err,
      );
    }
  }

  // ─── Auto-generate InvoiceItem on Order Completion ────────────────────────

  @OnEvent(NOTIFICATION_EVENTS.ORDER_RESULT_READY, { async: true })
  async handleRadiologyOrderBilled(payload: {
    orderId: string;
    clinicId: string;
    patientId: string;
  }): Promise<void> {
    const order = await this.orderRepo.findOne({
      where: { id: payload.orderId, type: ancillary_order_type.RADIOLOGY },
    });
    if (!order) return;
    // Exams from a center's catalog are billed by the cashier at check-in
    // (RadiologyBillingService). This handler only covers older orders.
    if ((order as any).examId) return;

    // Fetch the detail explicitly since the relation isn't on the parent entity
    const detailRepo = this.orderRepo.manager.getRepository(
      'radiology_order_detail',
    );
    const radiologyDetail = await detailRepo.findOne({
      where: { orderId: order.id },
    });

    const billingClinicId = order.destinationClinicId || order.clinicId;
    if (!billingClinicId || !order.patientId) {
      this.logger.warn(`Order ${order.id} has no facility or patient. Cannot bill.`);
      return;
    }

    // Per-exam price when configured, otherwise per modality. Never query with
    // an undefined code: TypeORM would drop the filter and pick any price.
    const modality = radiologyDetail?.['modality'];
    const priceItem = modality
      ? await this.priceListRepo.findOne({
          where: { clinicId: billingClinicId, isActive: true, serviceCode: modality },
        })
      : null;
    if (!priceItem) {
      // No price configured: never create a silent 0 DA invoice (in-clinic
      // ultrasound is usually part of the consultation fee).
      this.logger.log(`No price for ${modality ?? 'radiology'} at ${billingClinicId}: order ${order.id} not invoiced`);
      return;
    }

    // One invoice per order (invoice.order_id is unique). Never append to an
    // unrelated draft of the same patient.
    let invoice = await this.invoiceRepo.findOne({
      where: { clinicId: billingClinicId, orderId: order.id },
    });
    if (invoice) {
      this.logger.log(`Order ${order.id} already invoiced (${invoice.id})`);
      return;
    }

    // Creator: a member of the billing facility (owner), never a random string
    // and never the referring doctor of another clinic.
    const ownerRows: Array<{ user_id: string }> = await this.orderRepo.query(
      `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1
       UNION SELECT fo.user_id FROM facility_ownership fo WHERE fo.clinic_id = $1 LIMIT 1`,
      [billingClinicId],
    );
    const creatorId = ownerRows?.[0]?.user_id;
    if (!creatorId) {
      this.logger.warn(`No owner found for facility ${billingClinicId}. Cannot bill order ${order.id}.`);
      return;
    }

    invoice = await this.createInvoice(billingClinicId, creatorId, {
      patientId: order.patientId,
      // visitId of a referring clinic must not leak onto the center's invoice
      visitId:
        order.clinicId === billingClinicId ? order.visitId || undefined : undefined,
    } as any);
    invoice.orderId = order.id;
    await this.invoiceRepo.save(invoice);

    // Add item idempotently (unique index on invoice_id + source_type + source_id prevents duplicates)
    try {
      await this.addItem(billingClinicId, invoice.id, {
        description: priceItem.serviceName || `Radiology Exam - ${order.accessionNumber}`,
        unitPrice: Number(priceItem.unitPrice ?? 0),
        quantity: 1,
        priceListItemId: priceItem.id,
        sourceType: 'ORDER',
        sourceId: order.id,
      });
      this.logger.log(
        `Billed radiology order ${order.id} on invoice ${invoice.id}`,
      );
    } catch (e: any) {
      if (e.code === '23505') {
        // unique violation — already invoiced
        this.logger.log(`Invoice item already exists for order ${order.id}`);
        return;
      }
      throw e;
    }
  }

  // ─── Invoice CRUD ──────────────────────────────────────────────────────────

  /**
   * Next number of the facility's yearly sequence, inside the caller's transaction: the
   * sequence row stays locked until commit, so two invoices finalized at the same moment
   * never get the same number, and a rolled-back finalize gives its number back.
   */
  async nextInvoiceNumber(m: EntityManager, clinicId: string): Promise<string> {
    const year = new Date().getFullYear();
    await m.query(
      `INSERT INTO billing_invoice_sequence (id, clinic_id, year, last_seq, prefix)
       VALUES (uuid_generate_v4(), $1, $2, 0, 'INV') ON CONFLICT (clinic_id, year) DO NOTHING`,
      [clinicId, year],
    );
    for (;;) {
      const res = await m.query(
        `UPDATE billing_invoice_sequence SET last_seq = last_seq + 1 WHERE clinic_id = $1 AND year = $2 RETURNING last_seq, prefix`,
        [clinicId, year],
      );
      // UPDATE … RETURNING through query() gives [rows, count]
      const row = Array.isArray(res?.[0]) ? res[0][0] : res?.[0];
      const number = `${row.prefix}-${year}-${String(row.last_seq).padStart(4, '0')}`;
      const [taken] = await m.query(`SELECT 1 FROM billing_invoice WHERE clinic_id = $1 AND invoice_number = $2 LIMIT 1`, [clinicId, number]);
      if (!taken) return number; // numbers given by an older version are skipped
    }
  }

  /** Kept for callers outside a transaction. */
  async generateInvoiceNumber(clinicId: string): Promise<string> {
    return this.invoiceRepo.manager.transaction((m) => this.nextInvoiceNumber(m, clinicId));
  }

  async createInvoice(
    clinicId: string,
    userId: string,
    dto: CreateInvoiceDto,
  ): Promise<InvoiceEntity> {
    const invoice = this.invoiceRepo.create({
      ...dto,
      clinicId,
      createdById: userId,
      updatedById: userId,
      status: invoice_status.DRAFT,
      // The number is given when the invoice is finalized, so a deleted draft never
      // leaves a hole in the sequence (an admin may still set one explicitly).
      invoiceNumber: dto.invoiceNumber || null,
      taxType: dto.taxType || TaxType.VAT,
      taxRate: dto.taxRate ?? (dto.taxType === TaxType.EXEMPT ? 0 : 19),
      isTaxExempt: dto.isTaxExempt || false,
    });
    const saved = await this.invoiceRepo.save(invoice);

    // Only emit notification when there is a registered patient to notify
    if (saved.patientId) {
      const payload = {
        eventName: 'billing.invoice.generated',
        invoiceId: saved.id,
        patientId: saved.patientId,
        clinicId,
        channels: [NotificationChannel.IN_APP],
        context: {
          invoiceAmount: String(saved.totalAmount),
          dueDate: saved.dueDate ? saved.dueDate.toDateString() : 'N/A',
        },
      };
      this.eventEmitter.emit('billing.invoice.generated', payload);
    }
    return saved;
  }

  async updateInvoice(
    clinicId: string,
    invoiceId: string,
    userId: string,
    dto: UpdateInvoiceDto,
  ): Promise<InvoiceEntity> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (invoice.status !== invoice_status.DRAFT) {
      throw new BadRequestException('Only DRAFT invoices can be edited');
    }

    // Ownership / identity fields are never client-editable.
    const {
      clinicId: _c,
      id: _i,
      invoiceNumber: _n,
      status: _s,
      paidAmount: _p,
      createdById: _cb,
      ...editable
    } = dto as any;
    Object.assign(invoice, editable);
    invoice.updatedById = userId;

    await this.recalculateInvoice(invoice);
    return this.invoiceRepo.save(invoice);
  }

  async cancelInvoice(
    clinicId: string,
    invoiceId: string,
    userId: string,
    reason: string,
  ): Promise<InvoiceEntity> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (
      [invoice_status.PAID, invoice_status.PARTIALLY_PAID].includes(
        invoice.status,
      )
    ) {
      throw new BadRequestException(
        'Cannot cancel a paid or partially paid invoice. Use refund instead.',
      );
    }

    invoice.status = invoice_status.CANCELLED;
    invoice.cancellationReason = reason;
    invoice.updatedById = userId;

    return this.invoiceRepo.save(invoice);
  }

  async findInvoices(
    clinicId: string,
    patientId?: string,
    doctorId?: string,
    visitId?: string,
    branchId?: string,
  ) {
    const where: any = { clinicId };
    if (patientId) where.patientId = patientId;
    if (doctorId) where.doctorId = doctorId;
    if (visitId) where.visitId = visitId;
    if (branchId) where.branchId = branchId;
    return this.invoiceRepo.find({
      where,
      relations: ['items', 'patient', 'doctor', 'doctor.user'],
      order: { createdAt: 'DESC' },
    });
  }

  async findInvoice(clinicId: string, id: string): Promise<InvoiceEntity> {
    // Never query with an undefined tenant key (TypeORM would drop the filter).
    if (!clinicId) throw new BadRequestException('Facility is required');
    const invoice = await this.invoiceRepo.findOne({
      where: { id, clinicId },
      relations: ['items', 'patient', 'doctor', 'doctor.user'],
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async findInvoiceById(id: string): Promise<InvoiceEntity> {
    const invoice = await this.invoiceRepo.findOne({
      where: { id },
      relations: ['items', 'patient', 'doctor', 'doctor.user', 'clinic'],
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async findInvoicesForPatient(
    patientId: string,
    branchId?: string,
    clinicId?: string,
  ): Promise<InvoiceEntity[]> {
    const qb = this.invoiceRepo
      .createQueryBuilder('invoice')
      .leftJoinAndSelect('invoice.items', 'items')
      .leftJoinAndSelect('invoice.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'doctorUser')
      .leftJoinAndSelect('invoice.clinic', 'clinic')
      .where('invoice.patientId = :patientId', { patientId })
      .andWhere('invoice.status != :draftStatus', {
        draftStatus: invoice_status.DRAFT,
      });

    if (branchId) {
      qb.andWhere('(invoice.branchId = :branchId OR invoice.branchId IS NULL)', {
        branchId,
      });
    }

    if (clinicId) {
      qb.andWhere('invoice.clinicId = :clinicId', { clinicId });
    }

    qb.orderBy('invoice.createdAt', 'DESC');
    return qb.getMany();
  }

  async addItem(
    clinicId: string,
    invoiceId: string,
    dto: AddInvoiceItemDto,
  ): Promise<InvoiceItemEntity> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (invoice.status !== invoice_status.DRAFT) {
      throw new BadRequestException('Can only add items to DRAFT invoices');
    }

    // Same act again: one line with a bigger quantity. A line tied to its own source
    // (a dental act, an order) is never merged: each source is billed once, on its own line.
    let item = dto.sourceId
      ? null
      : await this.itemRepo.findOne({
          where: [
            ...(dto.priceListItemId ? [{ invoiceId, priceListItemId: dto.priceListItemId, sourceId: IsNull() }] : []),
            { invoiceId, description: dto.description, sourceId: IsNull() },
          ],
        });

    if (item) {
      item.quantity = Number(item.quantity) + Number(dto.quantity || 1);
      item.total =
        Number(item.quantity) *
        Number(item.unitPrice) *
        (1 - (item.discountPct || 0) / 100);
      await this.itemRepo.save(item);
    } else {
      const total =
        Number(dto.quantity) *
        Number(dto.unitPrice) *
        (1 - (dto.discountPct || 0) / 100);
      item = this.itemRepo.create({ ...dto, invoiceId, total });
      await this.itemRepo.save(item);
    }

    await this.recalculateInvoice(invoice);
    return item;
  }

  async removeItem(
    clinicId: string,
    invoiceId: string,
    itemId: string,
  ): Promise<void> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (invoice.status !== invoice_status.DRAFT) {
      throw new BadRequestException(
        'Can only remove items from DRAFT invoices',
      );
    }

    const item = await this.itemRepo.findOne({
      where: { id: itemId, invoiceId },
    });
    if (!item) throw new NotFoundException('Invoice item not found');

    await this.itemRepo.remove(item);
    await this.recalculateInvoice(invoice);
    await this.invoiceRepo.save(invoice);
  }

  /** Set (or clear) the stored-PDF reference. Returns the previous one. */
  async updateInvoicePdfUrl(
    clinicId: string,
    invoiceId: string,
    pdfUrl: string | null,
  ): Promise<string | null> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    const previous = invoice.pdfUrl ?? null;
    await this.invoiceRepo.update({ id: invoice.id }, { pdfUrl });
    return previous;
  }

  /** Delete a stored invoice PDF, current ("medoc:…") or old (invoice-bucket URL) format. */
  private async deleteInvoicePdf(ref: string | null | undefined) {
    if (!ref) return;
    if (ref.startsWith('medoc:')) {
      await this.storageService.deleteExactFile('medoc', ref.slice('medoc:'.length));
    } else {
      await this.storageService.deleteFromUrl('invoice', ref);
    }
  }

  async finalizeInvoice(
    clinicId: string,
    invoiceId: string,
    userId: string,
  ): Promise<InvoiceEntity> {
    await this.invoiceRepo.manager.transaction(async (m) => {
      const invoice = await this.lockInvoice(m, clinicId, invoiceId);
      if (invoice.status !== invoice_status.DRAFT) throw new BadRequestException('INVOICE_NOT_DRAFT');
      await this.finalizeLocked(m, invoice, userId);
    });
    const saved = await this.findInvoice(clinicId, invoiceId);
    this.emitFinalized(saved);
    return saved;
  }

  /** Totals, number, status: the draft becomes a real invoice (caller holds the row lock). */
  private async finalizeLocked(m: EntityManager, invoice: InvoiceEntity, userId: string) {
    const items = await m.find(InvoiceItemEntity, { where: { invoiceId: invoice.id } });
    if (!items.length) throw new BadRequestException('INVOICE_EMPTY');
    this.computeTotals(invoice, items);
    if (!invoice.invoiceNumber) invoice.invoiceNumber = await this.nextInvoiceNumber(m, invoice.clinicId);
    invoice.status = invoice_status.FINALIZED;
    invoice.finalizedAt = new Date();
    invoice.updatedById = userId;
    await m.save(InvoiceEntity, invoice);
  }

  private emitFinalized(saved: InvoiceEntity) {
    this.eventEmitter.emit('billing.invoice.finalized', {
      eventName: 'billing.invoice.finalized',
      invoiceId: saved.id,
      patientId: saved.patientId,
      clinicId: saved.clinicId,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: { invoiceAmount: String(saved.totalAmount) },
    });
  }

  /** The invoice row, locked until the transaction ends (no relations: FOR UPDATE). */
  private async lockInvoice(m: EntityManager, clinicId: string, id: string): Promise<InvoiceEntity> {
    if (!clinicId) throw new BadRequestException('Facility is required');
    const invoice = await m.getRepository(InvoiceEntity).findOne({ where: { id, clinicId }, lock: { mode: 'pessimistic_write' } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  /**
   * paidAmount and status from the payments themselves (received − refunded), never by
   * adding to the previous value: it cannot drift, whatever happened before.
   */
  private async settle(m: EntityManager, invoice: InvoiceEntity, userId?: string) {
    const [p] = await m.query(
      `SELECT COALESCE(SUM(amount), 0) AS received FROM billing_payment WHERE invoice_id = $1 AND status = ANY($2)`,
      [invoice.id, RECEIVED],
    );
    const [r] = await m.query(
      `SELECT COALESCE(SUM(amount), 0) AS refunded FROM billing_refund WHERE invoice_id = $1 AND status = 'COMPLETED'`,
      [invoice.id],
    );
    const paid = Math.max(0, cents(p?.received) - cents(r?.refunded));
    invoice.paidAmount = paid / 100;
    if (![invoice_status.DRAFT, invoice_status.CANCELLED].includes(invoice.status)) {
      const total = cents(invoice.totalAmount);
      if (paid > 0 && paid >= total) invoice.status = invoice_status.PAID;
      else if (paid > 0) invoice.status = invoice_status.PARTIALLY_PAID;
      else if (cents(r?.refunded) > 0) invoice.status = invoice_status.REFUNDED;
      else invoice.status = invoice.dueDate && new Date(invoice.dueDate) < new Date() ? invoice_status.OVERDUE : invoice_status.FINALIZED;
    }
    invoice.pdfUrl = null; // legacy stored copy is stale
    if (userId) invoice.updatedById = userId;
    await m.save(InvoiceEntity, invoice);
  }

  /** One payment on a finalized invoice (lab / imaging desks, older screens). */
  async recordPayment(
    clinicId: string,
    invoiceId: string,
    userId: string,
    dto: RecordPaymentDto,
  ): Promise<BillingPaymentEntity> {
    const res = await this.collect(clinicId, invoiceId, userId, {
      payments: [{ amount: dto.amount, method: dto.method, reference: dto.reference, notes: dto.notes, cashReceived: (dto as any).cashReceived }],
      clientKey: (dto as any).clientKey,
      finalize: false,
    });
    return res.payments[0];
  }

  /**
   * Encaisser: (finalize the draft if asked, giving it its number) then record one or more
   * payments (cash + card…), all or nothing, under a lock on the invoice. More than what is
   * due is refused. The same clientKey sent twice records nothing the second time.
   */
  async collect(
    clinicId: string,
    invoiceId: string,
    userId: string,
    dto: CollectDto & { finalize?: boolean },
  ): Promise<{ invoice: InvoiceEntity; payments: BillingPaymentEntity[]; finalized: boolean }> {
    const lines: PaymentLineDto[] = (dto.payments ?? []).filter((l) => cents(l.amount) > 0);
    if (!lines.length) throw new BadRequestException('AMOUNT_REQUIRED');
    let finalized = false;
    let repeat = false;
    const payments = await this.invoiceRepo.manager.transaction(async (m) => {
      const invoice = await this.lockInvoice(m, clinicId, invoiceId);
      if (dto.clientKey) {
        const done = await m.find(BillingPaymentEntity, { where: { invoiceId, clientKey: Like(`${dto.clientKey}#%`) } });
        if (done.length) { repeat = true; return done; }
      }
      if (invoice.status === invoice_status.DRAFT && dto.finalize !== false) {
        await this.finalizeLocked(m, invoice, userId);
        finalized = true;
      }
      if (!PAYABLE.includes(invoice.status)) throw new BadRequestException('INVOICE_NOT_PAYABLE');
      const due = cents(invoice.totalAmount) - cents(invoice.paidAmount);
      const sum = lines.reduce((s, l) => s + cents(l.amount), 0);
      if (sum > due) throw new BadRequestException('AMOUNT_EXCEEDS_DUE');
      const out: BillingPaymentEntity[] = [];
      for (const [i, l] of lines.entries()) {
        const method = l.method ?? payment_method.CASH;
        const cash = method === payment_method.CASH && l.cashReceived != null && cents(l.cashReceived) >= cents(l.amount) ? Number(l.cashReceived) : null;
        out.push(await m.save(BillingPaymentEntity, m.create(BillingPaymentEntity, {
          invoiceId,
          amount: cents(l.amount) / 100,
          method,
          status: payment_status.COMPLETED,
          reference: l.reference?.trim() || null,
          notes: l.notes?.trim() || null,
          cashReceived: cash,
          clientKey: dto.clientKey ? `${dto.clientKey}#${i}` : null,
          createdById: userId,
        })));
      }
      await this.settle(m, invoice, userId);
      return out;
    });
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (!repeat) {
      if (finalized) this.emitFinalized(invoice);
      for (const pay of payments) {
        this.eventEmitter.emit('billing.payment.confirmed', {
          eventName: 'billing.payment.confirmed',
          invoiceId: invoice.id,
          patientId: invoice.patientId,
          clinicId,
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: { invoiceAmount: String(pay.amount) },
          data: { paymentId: pay.id },
        });
      }
    }
    return { invoice, payments, finalized };
  }

  /**
   * A payment entered by mistake, cancelled the same day: kept (marked CANCELLED, who and
   * why) for the audit trail, and the invoice is settled again. Later it is a refund.
   */
  async cancelPayment(clinicId: string, paymentId: string, userId: string, reason: string) {
    const why = (reason ?? '').trim();
    if (!why) throw new BadRequestException('REASON_REQUIRED');
    await this.invoiceRepo.manager.transaction(async (m) => {
      const payment = await m.findOne(BillingPaymentEntity, { where: { id: paymentId } });
      if (!payment) throw new NotFoundException('Payment not found');
      const invoice = await this.lockInvoice(m, clinicId, payment.invoiceId);
      const sameDay = new Date(payment.paidAt).toDateString() === new Date().toDateString();
      const [refund] = await m.query(`SELECT 1 FROM billing_refund WHERE payment_id = $1 AND status <> 'REJECTED' LIMIT 1`, [paymentId]);
      if (payment.status !== payment_status.COMPLETED || !sameDay || refund) throw new BadRequestException('PAYMENT_NOT_VOIDABLE');
      payment.status = payment_status.CANCELLED;
      payment.cancelledAt = new Date();
      payment.cancelledById = userId;
      payment.cancelReason = why.slice(0, 300);
      await m.save(BillingPaymentEntity, payment);
      await this.settle(m, invoice, userId);
    });
    const payment = await this.paymentRepo.findOne({ where: { id: paymentId } });
    return { payment, invoice: await this.findInvoice(clinicId, payment!.invoiceId) };
  }

  async getPayments(
    clinicId: string,
    invoiceId: string,
  ): Promise<BillingPaymentEntity[]> {
    await this.findInvoice(clinicId, invoiceId); // Verify access
    return this.paymentRepo.find({
      where: { invoiceId },
      order: { paidAt: 'DESC' },
    });
  }

  // ─── Cash day (caisse du jour) ─────────────────────────────────────────────

  /**
   * What came in on a day (Algiers time): payments by method and by cashier, cancelled
   * payments, refunds, and the invoices finalized that day that are still unpaid.
   * Computed from the payments themselves: nothing to keep in sync.
   */
  async cashDay(clinicId: string, q: { date?: string; branchId?: string; cashierId?: string }) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(q.date ?? '')
      ? q.date!
      : new Date(Date.now() + 3600_000).toISOString().slice(0, 10); // today in Algiers (UTC+1)
    const start = new Date(`${day}T00:00:00+01:00`);
    const end = new Date(start.getTime() + 86_400_000);
    const base: any[] = [clinicId, start, end];
    const branch = q.branchId ? ` AND i.branch_id = $4` : '';
    if (q.branchId) base.push(q.branchId);
    const payParams = [...base];
    let cashier = '';
    if (q.cashierId) { payParams.push(q.cashierId); cashier = ` AND p.created_by_id = $${payParams.length}`; }
    const rows: any[] = await this.invoiceRepo.query(
      `SELECT p.id, p.amount, p.method, p.status, p.reference, p.paid_at AS "paidAt", p.cash_received AS "cashReceived",
              p.cancel_reason AS "cancelReason", p.created_by_id AS "cashierId",
              TRIM(CONCAT(u."firstName", ' ', u."lastName")) AS "cashier",
              i.id AS "invoiceId", i.invoice_number AS "invoiceNumber", i.patient_id AS "patientId", i.patient_name AS "patientName"
         FROM billing_payment p
         JOIN billing_invoice i ON i.id = p.invoice_id
         LEFT JOIN "user" u ON u.id = p.created_by_id
        WHERE i.clinic_id = $1 AND p.paid_at >= $2 AND p.paid_at < $3${branch}${cashier}
        ORDER BY p.paid_at`,
      payParams,
    );
    const refunds: any[] = await this.invoiceRepo
      .query(
        `SELECT r.id, r.amount, r.reason, r.updated_at AS "at", i.invoice_number AS "invoiceNumber"
           FROM billing_refund r JOIN billing_invoice i ON i.id = r.invoice_id
          WHERE i.clinic_id = $1 AND r.status = 'COMPLETED' AND r.updated_at >= $2 AND r.updated_at < $3${branch}`,
        base,
      )
      .catch(() => []);
    const unpaid: any[] = await this.invoiceRepo.query(
      `SELECT i.id, i.invoice_number AS "invoiceNumber", i.total_amount AS "total", i.paid_amount AS "paid",
              i.patient_id AS "patientId", i.patient_name AS "patientName", i.finalized_at AS "finalizedAt",
              i.status, i.created_at AS "createdAt"
         FROM billing_invoice i
        WHERE i.clinic_id = $1${branch} AND i.deleted_at IS NULL
          AND ((i.status IN ('FINALIZED', 'PARTIALLY_PAID', 'OVERDUE') AND i.finalized_at >= $2 AND i.finalized_at < $3)
            -- a draft left by the doctor: collecting it finalizes it
            OR (i.status = 'DRAFT' AND i.total_amount > 0 AND i.created_at >= $2 AND i.created_at < $3))
        ORDER BY COALESCE(i.finalized_at, i.created_at) DESC`,
      base,
    );
    // patient names are encrypted at rest: read them through the entity
    const pids = [...new Set([...rows, ...unpaid].map((r) => r.patientId).filter(Boolean))];
    const names = new Map<string, string>();
    if (pids.length) {
      const pats = await this.invoiceRepo.manager
        .getRepository(PatientEntity)
        .find({ where: { id: In(pids) }, select: ['id', 'firstName', 'lastName'] });
      for (const pa of pats) names.set(pa.id, `${pa.firstName ?? ''} ${pa.lastName ?? ''}`.trim());
    }
    const who = (r: any) => (r.patientId ? names.get(r.patientId) : null) || r.patientName || '';
    const payments = rows.map((r) => ({
      ...r,
      amount: Number(r.amount),
      cashReceived: r.cashReceived == null ? null : Number(r.cashReceived),
      patient: who(r),
    }));
    const received = payments.filter((p) => RECEIVED.includes(p.status));
    const total = (list: { amount: number }[]) => list.reduce((acc, x) => acc + cents(x.amount), 0);
    const byMethod: Record<string, number> = {};
    for (const p of received) byMethod[p.method] = (byMethod[p.method] ?? 0) + cents(p.amount);
    const byCashier = new Map<string, { cashierId: string; cashier: string; count: number; total: number }>();
    for (const p of received) {
      const k = p.cashierId ?? '-';
      const e = byCashier.get(k) ?? { cashierId: k, cashier: p.cashier || '—', count: 0, total: 0 };
      e.count++;
      e.total += cents(p.amount);
      byCashier.set(k, e);
    }
    const receivedC = total(received);
    const refundedC = total(refunds.map((r) => ({ amount: Number(r.amount) })));
    return {
      date: day,
      payments,
      cancelled: payments.filter((p) => p.status === payment_status.CANCELLED),
      refunds: refunds.map((r) => ({ ...r, amount: Number(r.amount) })),
      unpaid: unpaid.map((u) => ({
        ...u,
        total: Number(u.total),
        paid: Number(u.paid),
        due: (cents(u.total) - cents(u.paid)) / 100,
        patient: who(u),
      })),
      totals: {
        received: receivedC / 100,
        refunded: refundedC / 100,
        net: (receivedC - refundedC) / 100,
        cash: (byMethod[payment_method.CASH] ?? 0) / 100,
        count: received.length,
        byMethod: Object.fromEntries(Object.entries(byMethod).map(([k, v]) => [k, v / 100])),
      },
      byCashier: [...byCashier.values()].map((c) => ({ ...c, total: c.total / 100 })),
    };
  }

  // ─── Price List ────────────────────────────────────────────────────────────

  async createPriceListItem(
    clinicId: string,
    userId: string,
    dto: CreatePriceListDto,
  ): Promise<PriceListEntity> {
    const item = this.priceListRepo.create({
      ...dto,
      clinicId,
      createdById: userId,
      updatedById: userId,
    });
    return this.priceListRepo.save(item);
  }

  /** The facility's acts (confirmed and proposed), with who proposed what. */
  async getPriceList(
    clinicId: string,
    branchId?: string,
  ): Promise<(PriceListEntity & { proposedByName?: string | null })[]> {
    const qb = this.priceListRepo
      .createQueryBuilder('pl')
      .where('pl.clinicId = :clinicId', { clinicId })
      .andWhere('pl.isActive = true');
    if (branchId)
      qb.andWhere('(pl.branchId = :branchId OR pl.branchId IS NULL)', {
        branchId,
      });
    const items = await qb.orderBy('pl.serviceName', 'ASC').getMany();
    const ids = [...new Set(items.map((i) => i.proposedById).filter(Boolean))] as string[];
    const names = new Map<string, string>();
    if (ids.length) {
      const rows = await this.priceListRepo.query(`SELECT id, "firstName" AS "f", "lastName" AS "l" FROM "user" WHERE id = ANY($1::uuid[])`, [ids]).catch(() => []);
      for (const r of rows) names.set(r.id, `${r.f ?? ''} ${r.l ?? ''}`.trim());
    }
    return items.map((i) => Object.assign(i, { proposedByName: i.proposedById ? names.get(i.proposedById) ?? null : null }));
  }

  async updatePriceListItem(clinicId: string, id: string, userId: string, dto: UpdatePriceListDto): Promise<PriceListEntity> {
    const item = await this.priceListRepo.findOne({ where: { id, clinicId } });
    if (!item) throw new NotFoundException('Price list item not found');
    if (dto.serviceName !== undefined) item.serviceName = dto.serviceName.trim().slice(0, 200);
    if (dto.serviceCode !== undefined) item.serviceCode = dto.serviceCode?.trim() || null;
    if (dto.unitPrice !== undefined) item.unitPrice = cents(dto.unitPrice) / 100;
    if (dto.specialty !== undefined) item.specialty = dto.specialty || null;
    if (dto.description !== undefined) item.description = dto.description || null;
    if (dto.isActive !== undefined) item.isActive = dto.isActive;
    if (dto.confirm) item.status = 'ACTIVE'; // a billing manager confirms a proposed act
    item.updatedById = userId;
    return this.priceListRepo.save(item);
  }

  /**
   * An act someone needs that is not in the list yet. The same act (code or name, accents and
   * case ignored) is never created twice: the existing one is returned. A billing manager's
   * act is confirmed at once; a doctor's is PROPOSED (usable now, confirmed later).
   */
  async ensureAct(
    clinicId: string,
    userId: string,
    act: { name: string; price: number; code?: string | null; specialty?: string | null; branchId?: string | null },
    asManager: boolean,
  ): Promise<PriceListEntity> {
    const known = actByCode(act.code);
    const name = (known?.label.fr ?? act.name ?? '').trim().slice(0, 200);
    if (!name) throw new BadRequestException('ACT_NAME_REQUIRED');
    if (!(Number(act.price) >= 0)) throw new BadRequestException('ACT_PRICE_REQUIRED');
    const list = await this.getPriceList(clinicId, act.branchId ?? undefined);
    const code = known?.code ?? (act.code?.trim() || null);
    const same = list.find((i) => (code && i.serviceCode?.toLowerCase() === code.toLowerCase()) || normalizeActName(i.serviceName) === normalizeActName(name));
    if (same) return same;
    return this.priceListRepo.save(this.priceListRepo.create({
      clinicId,
      branchId: null,
      serviceName: name,
      serviceCode: code,
      unitPrice: cents(act.price) / 100,
      specialty: act.specialty || null,
      status: asManager ? 'ACTIVE' : 'PROPOSED',
      proposedById: asManager ? null : userId,
      createdById: userId,
      updatedById: userId,
    }));
  }

  /** Change a line (DRAFT only). Price and discount: billing managers only (checked by the caller). */
  async updateItem(
    clinicId: string,
    invoiceId: string,
    itemId: string,
    dto: { quantity?: number; unitPrice?: number; discountPct?: number },
  ): Promise<InvoiceItemEntity> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (invoice.status !== invoice_status.DRAFT) throw new BadRequestException('INVOICE_NOT_DRAFT');
    const item = await this.itemRepo.findOne({ where: { id: itemId, invoiceId } });
    if (!item) throw new NotFoundException('Invoice item not found');
    if (dto.quantity !== undefined) {
      if (!(dto.quantity >= 1 && dto.quantity <= 999)) throw new BadRequestException('Quantity must be between 1 and 999');
      item.quantity = Math.round(dto.quantity);
    }
    if (dto.unitPrice !== undefined) item.unitPrice = cents(dto.unitPrice) / 100;
    if (dto.discountPct !== undefined) item.discountPct = Math.min(100, Math.max(0, Number(dto.discountPct)));
    item.total = cents(Number(item.quantity) * Number(item.unitPrice) * (1 - (Number(item.discountPct) || 0) / 100)) / 100;
    await this.itemRepo.save(item);
    await this.recalculateInvoice(invoice);
    return item;
  }

  // ─── Insurance & Corporate ─────────────────────────────────────────────────

  async getInsuranceProviders() {
    return this.providerRepo.find({
      where: { isActive: true },
      relations: ['plans'],
    });
  }

  async getCorporateAccounts(clinicId: string) {
    return this.corporateRepo.find({ where: { clinicId, isActive: true } });
  }

  async createInsuranceProvider(
    dto: CreateInsuranceProviderDto,
  ): Promise<InsuranceProviderEntity> {
    const provider = this.providerRepo.create(dto);
    return this.providerRepo.save(provider);
  }

  async createInsurancePlan(
    providerId: string,
    dto: CreateInsurancePlanDto,
  ): Promise<InsurancePlanEntity> {
    const plan = this.insurancePlanRepo.create({ ...dto, providerId });
    return this.insurancePlanRepo.save(plan);
  }

  async createCorporateAccount(
    clinicId: string,
    dto: CreateCorporateAccountDto,
  ): Promise<CorporateAccountEntity> {
    const account = this.corporateRepo.create({ ...dto, clinicId });
    return this.corporateRepo.save(account);
  }

  // ─── Delete Operations ─────────────────────────────────────────────────────

  /** Archived, not deleted: past invoice lines keep pointing to it. */
  async deletePriceListItem(clinicId: string, id: string): Promise<void> {
    const res = await this.priceListRepo.update({ id, clinicId }, { isActive: false });
    if (!res.affected) throw new NotFoundException('Price list item not found');
  }

  async deleteInsuranceProvider(id: string): Promise<void> {
    // Soft delete or hide
    const res = await this.providerRepo.update(id, { isActive: false });
    if (!res.affected)
      throw new NotFoundException('Insurance provider not found');
  }

  async deleteInsurancePlan(providerId: string, planId: string): Promise<void> {
    const res = await this.insurancePlanRepo.delete({ id: planId, providerId });
    if (!res.affected) throw new NotFoundException('Insurance plan not found');
  }

  async deleteCorporateAccount(clinicId: string, id: string): Promise<void> {
    const res = await this.corporateRepo.update(
      { id, clinicId },
      { isActive: false },
    );
    if (!res.affected)
      throw new NotFoundException('Corporate account not found');
  }

  async findPayment(
    clinicId: string,
    paymentId: string,
  ): Promise<BillingPaymentEntity> {
    const payment = await this.paymentRepo.findOne({
      where: { id: paymentId },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    await this.findInvoice(clinicId, payment.invoiceId); // Verify access
    return payment;
  }

  async createRefund(
    clinicId: string,
    userId: string,
    dto: CreateRefundDto,
  ): Promise<RefundEntity> {
    const payment = await this.findPayment(clinicId, dto.paymentId);
    if (payment.status !== payment_status.COMPLETED) {
      throw new BadRequestException('Can only refund completed payments');
    }

    const refund = this.refundRepo.create({
      ...dto,
      invoiceId: payment.invoiceId,
      status: refund_status.PENDING,
      createdById: userId,
    });
    return this.refundRepo.save(refund);
  }

  async approveRefund(
    clinicId: string,
    refundId: string,
    userId: string,
  ): Promise<RefundEntity> {
    const refund = await this.refundRepo.findOne({ where: { id: refundId } });
    if (!refund) throw new NotFoundException('Refund not found');
    if (refund.status !== refund_status.PENDING) {
      throw new BadRequestException('Refund is not pending');
    }

    const payment = await this.findPayment(clinicId, refund.paymentId);
    if (cents(refund.amount) > cents(payment.amount)) throw new BadRequestException('REFUND_EXCEEDS_PAYMENT');

    await this.invoiceRepo.manager.transaction(async (m) => {
      const invoice = await this.lockInvoice(m, clinicId, refund.invoiceId);
      refund.status = refund_status.COMPLETED;
      refund.approvedById = userId;
      await m.save(RefundEntity, refund);
      payment.status = cents(refund.amount) >= cents(payment.amount) ? payment_status.REFUNDED : payment_status.PARTIALLY_REFUNDED;
      await m.save(BillingPaymentEntity, payment);
      await this.settle(m, invoice, userId);
    });
    return refund;
  }

  async rejectRefund(
    clinicId: string,
    refundId: string,
    userId: string,
    notes: string,
  ): Promise<RefundEntity> {
    const refund = await this.refundRepo.findOne({ where: { id: refundId } });
    if (!refund) throw new NotFoundException('Refund not found');

    refund.status = refund_status.REJECTED;
    refund.notes = notes;
    refund.approvedById = userId;
    return this.refundRepo.save(refund);
  }

  async getRefunds(
    clinicId: string,
    invoiceId?: string,
  ): Promise<RefundEntity[]> {
    const where: any = {};
    if (invoiceId) {
      await this.findInvoice(clinicId, invoiceId); // Verify access
      where.invoiceId = invoiceId;
    }
    return this.refundRepo.find({ where, order: { createdAt: 'DESC' } });
  }

  // ─── Private helpers ───────────────────────────────────────────────────────

  private async recalculateInvoice(invoice: InvoiceEntity): Promise<void> {
    const items = await this.itemRepo.find({
      where: { invoiceId: invoice.id },
    });
    invoice.items = items; // Update in-memory relation to prevent TypeORM orphan removal on cascade save
    this.computeTotals(invoice, items);
    await this.invoiceRepo.save(invoice);
  }

  /** Subtotal − discounts + tax − insurance coverage, rounded to the cent. */
  private computeTotals(invoice: InvoiceEntity, items: InvoiceItemEntity[]) {
    const subtotal = items.reduce((acc, i) => acc + cents(i.total), 0) / 100;
    const n = (v: unknown) => Number(v) || 0;
    const totalAfterDiscount = subtotal - subtotal * (n(invoice.discountPct) / 100) - n(invoice.discountAmount);
    invoice.taxAmount = invoice.isTaxExempt || invoice.taxType === TaxType.EXEMPT
      ? 0
      : cents(totalAfterDiscount * (n(invoice.taxRate) / 100)) / 100;
    invoice.subtotal = subtotal;
    invoice.totalAmount = Math.max(0, cents(totalAfterDiscount + n(invoice.taxAmount) - n(invoice.insuranceCoverage)) / 100);
  }
}
