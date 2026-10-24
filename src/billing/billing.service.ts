import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
} from './dto/billing.dto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  NotificationChannel,
  ancillary_order_type,
} from 'src/common/enum/all.enum';
import { StorageService } from 'src/storage/storage.service';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';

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

    // Fetch the detail explicitly since the relation isn't on the parent entity
    const detailRepo = this.orderRepo.manager.getRepository(
      'radiology_order_detail',
    );
    const radiologyDetail = await detailRepo.findOne({
      where: { orderId: order.id },
    });

    const billingClinicId = order.destinationClinicId || order.clinicId;
    if (!billingClinicId) {
      this.logger.warn(
        `Order ${order.id} has no destinationClinicId or clinicId. Cannot bill.`,
      );
      return;
    }

    // Find the price list item for this exam
    const priceItem = await this.priceListRepo.findOne({
      where: {
        clinicId: billingClinicId,
        isActive: true,
        serviceCode: radiologyDetail?.['modality'],
      },
    });

    // Find or create an invoice for this patient/clinic
    let invoice = await this.invoiceRepo.findOne({
      where: {
        clinicId: billingClinicId,
        patientId: order.patientId,
        status: invoice_status.DRAFT,
      },
    });

    if (!invoice) {
      invoice = await this.createInvoice(
        billingClinicId,
        order.requesterId || 'system',
        {
          patientId: order.patientId,
          visitId: order.visitId || undefined,
        },
      );
      // Set the orderId as idempotency key
      invoice.orderId = order.id;
      await this.invoiceRepo.save(invoice);
    }

    // Add item idempotently (unique index on invoice_id + source_type + source_id prevents duplicates)
    try {
      await this.addItem(billingClinicId, invoice.id, {
        description:
          priceItem?.serviceName || `Radiology Exam - ${order.accessionNumber}`,
        unitPrice: Number(priceItem?.unitPrice ?? 0),
        quantity: 1,
        priceListItemId: priceItem?.id ?? undefined,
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

  async generateInvoiceNumber(clinicId: string): Promise<string> {
    const year = new Date().getFullYear();
    let sequence = await this.sequenceRepo.findOne({
      where: { clinicId, year },
    });

    if (!sequence) {
      sequence = this.sequenceRepo.create({
        clinicId,
        year,
        lastSeq: 0,
        prefix: 'INV',
      });
    }

    let invoiceNumber = '';
    let exists = true;

    // Safety loop to skip already taken numbers
    while (exists) {
      sequence.lastSeq += 1;
      const seqStr = sequence.lastSeq.toString().padStart(4, '0');
      invoiceNumber = `${sequence.prefix}-${year}-${seqStr}`;

      // Check if this number is already used in the invoice table for this clinic
      const existing = await this.invoiceRepo.findOne({
        where: { clinicId, invoiceNumber },
        select: ['id'],
      });

      if (!existing) {
        exists = false;
      }
    }

    await this.sequenceRepo.save(sequence);
    return invoiceNumber;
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
      invoiceNumber:
        dto.invoiceNumber || (await this.generateInvoiceNumber(clinicId)),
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

    Object.assign(invoice, dto);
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

    // Check for existing item to group (by priceListItemId or description)
    let item = await this.itemRepo.findOne({
      where: [
        { invoiceId, priceListItemId: dto.priceListItemId },
        { invoiceId, description: dto.description },
      ].filter((w) => w.priceListItemId || w.description),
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

  async updateInvoicePdfUrl(
    clinicId: string,
    invoiceId: string,
    pdfUrl: string,
  ): Promise<void> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    invoice.pdfUrl = pdfUrl;
    await this.invoiceRepo.save(invoice);
  }

  async finalizeInvoice(
    clinicId: string,
    invoiceId: string,
    userId: string,
  ): Promise<InvoiceEntity> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (invoice.status !== invoice_status.DRAFT) {
      throw new BadRequestException('Only DRAFT invoices can be finalized');
    }
    await this.recalculateInvoice(invoice);
    invoice.status = invoice_status.FINALIZED;
    invoice.finalizedAt = new Date();
    invoice.updatedById = userId;
    const saved = await this.invoiceRepo.save(invoice);

    const payload = {
      eventName: 'billing.invoice.finalized',
      invoiceId: saved.id,
      patientId: saved.patientId,
      clinicId,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: {
        invoiceAmount: String(saved.totalAmount),
      },
    };
    this.eventEmitter.emit('billing.invoice.finalized', payload);
    return saved;
  }

  async recordPayment(
    clinicId: string,
    invoiceId: string,
    userId: string,
    dto: RecordPaymentDto,
  ): Promise<BillingPaymentEntity> {
    const invoice = await this.findInvoice(clinicId, invoiceId);
    if (
      ![invoice_status.FINALIZED, invoice_status.PARTIALLY_PAID].includes(
        invoice.status,
      )
    ) {
      throw new BadRequestException(
        'Invoice must be FINALIZED or PARTIALLY_PAID to record payment',
      );
    }

    const payment = this.paymentRepo.create({
      invoiceId,
      amount: dto.amount,
      method: dto.method ?? payment_method.CASH,
      status: payment_status.COMPLETED,
      reference: dto.reference,
      notes: dto.notes,
      createdById: userId,
    });
    await this.paymentRepo.save(payment);

    invoice.paidAmount = Number(invoice.paidAmount) + Number(dto.amount);
    if (invoice.paidAmount >= invoice.totalAmount) {
      invoice.status = invoice_status.PAID;
    } else {
      invoice.status = invoice_status.PARTIALLY_PAID;
    }

    if (invoice.pdfUrl) {
      try {
        await this.storageService.deleteFromUrl('invoice', invoice.pdfUrl);
      } catch (err) {
        this.logger.warn(`Failed to delete old PDF: ${err.message}`);
      }
    }
    invoice.pdfUrl = null;
    invoice.updatedById = userId;
    await this.invoiceRepo.save(invoice);

    const payload = {
      eventName: 'billing.payment.confirmed',
      invoiceId: invoice.id,
      patientId: invoice.patientId,
      clinicId,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: {
        invoiceAmount: String(dto.amount),
      },
      data: { paymentId: payment.id },
    };
    this.eventEmitter.emit('billing.payment.confirmed', payload);
    return payment;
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

  async getPriceList(
    clinicId: string,
    branchId?: string,
  ): Promise<PriceListEntity[]> {
    const qb = this.priceListRepo
      .createQueryBuilder('pl')
      .where('pl.clinicId = :clinicId', { clinicId })
      .andWhere('pl.isActive = true');
    if (branchId)
      qb.andWhere('(pl.branchId = :branchId OR pl.branchId IS NULL)', {
        branchId,
      });
    return qb.orderBy('pl.serviceName', 'ASC').getMany();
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

  async deletePriceListItem(clinicId: string, id: string): Promise<void> {
    const res = await this.priceListRepo.delete({ id, clinicId });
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

    const invoice = await this.findInvoice(clinicId, refund.invoiceId);
    const payment = await this.findPayment(clinicId, refund.paymentId);

    refund.status = refund_status.COMPLETED;
    refund.approvedById = userId;
    await this.refundRepo.save(refund);

    // Update payment status
    payment.status = payment_status.REFUNDED;
    await this.paymentRepo.save(payment);

    // Recalculate invoice paid amount
    invoice.paidAmount = Number(invoice.paidAmount) - Number(refund.amount);
    if (invoice.paidAmount <= 0) {
      invoice.status = invoice_status.FINALIZED;
    } else {
      invoice.status = invoice_status.PARTIALLY_PAID;
    }

    if (invoice.pdfUrl) {
      try {
        await this.storageService.deleteFromUrl('invoice', invoice.pdfUrl);
      } catch (err) {
        this.logger.warn(`Failed to delete old PDF: ${err.message}`);
      }
    }
    invoice.pdfUrl = null;
    await this.invoiceRepo.save(invoice);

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
    const subtotal = items.reduce((acc, i) => acc + Number(i.total), 0);

    // Apply Invoice-level Discount
    const discountFromPct = subtotal * (Number(invoice.discountPct) / 100);
    const totalAfterDiscount =
      subtotal - discountFromPct - Number(invoice.discountAmount);

    // Calculate Tax
    if (invoice.isTaxExempt || invoice.taxType === TaxType.EXEMPT) {
      invoice.taxAmount = 0;
    } else {
      invoice.taxAmount = totalAfterDiscount * (Number(invoice.taxRate) / 100);
    }

    // Total Amount = (Subtotal - Discounts + Tax) - Insurance Coverage
    const totalAmount =
      totalAfterDiscount +
      Number(invoice.taxAmount) -
      Number(invoice.insuranceCoverage);

    invoice.subtotal = subtotal;
    invoice.totalAmount = Math.max(0, totalAmount);
    await this.invoiceRepo.save(invoice);
  }
}
