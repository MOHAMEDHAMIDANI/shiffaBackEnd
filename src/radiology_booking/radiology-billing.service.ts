import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { BillingService } from 'src/billing/billing.service';
import { BillingConventionEntity } from './entity/billing_convention.entity';
import { RadiologyExamEntity } from './entity/radiology_exam.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { attachPatientNames } from './patient-names';
import { invoice_status, payment_method, TaxType } from 'src/common/enum/all.enum';

export type RadiologyBillingPolicy = 'PAY_AT_CHECKIN' | 'PAY_AT_COMPLETION';

export interface CheckInPayment {
  /** Exam from the catalog (required when the order has none, e.g. walk-in / referral). */
  examId?: string;
  conventionId?: string | null;
  /** Amount collected now; defaults to the patient part. */
  amount?: number;
  method?: payment_method;
  reference?: string;
  /** Let the patient pay later (requires MANAGE_BILLING, checked by the controller). */
  payLater?: boolean;
}

/**
 * Radiology billing: one invoice per exam, created at check-in by the
 * cashier. Catalog prices are what the patient pays (tax-exempt invoices).
 * A convention (CNAS, company...) covers part of the price: that part is
 * recorded as owed by the convention, the patient pays the rest.
 */
@Injectable()
export class RadiologyBillingService {
  private readonly logger = new Logger(RadiologyBillingService.name);

  constructor(
    @InjectRepository(BillingConventionEntity) private readonly conventionRepo: Repository<BillingConventionEntity>,
    @InjectRepository(RadiologyExamEntity) private readonly examRepo: Repository<RadiologyExamEntity>,
    @InjectRepository(AncillaryOrderEntity) private readonly orderRepo: Repository<AncillaryOrderEntity>,
    private readonly billing: BillingService,
    private readonly dataSource: DataSource,
    @InjectRepository(PatientEntity) private readonly patientRepo: Repository<PatientEntity>,
  ) {}

  // ─── Settings ────────────────────────────────────────────────────────────

  async getPolicy(clinicId: string): Promise<RadiologyBillingPolicy> {
    const [row] = await this.dataSource.query(`SELECT facility_config->>'radiologyBillingPolicy' AS p FROM clinic WHERE id = $1`, [clinicId]);
    return row?.p === 'PAY_AT_COMPLETION' ? 'PAY_AT_COMPLETION' : 'PAY_AT_CHECKIN';
  }

  async setPolicy(clinicId: string, policy: RadiologyBillingPolicy) {
    if (!['PAY_AT_CHECKIN', 'PAY_AT_COMPLETION'].includes(policy)) throw new BadRequestException('Unknown policy');
    await this.dataSource.query(
      `UPDATE clinic SET facility_config = COALESCE(facility_config, '{}'::jsonb) || jsonb_build_object('radiologyBillingPolicy', $2::text) WHERE id = $1`,
      [clinicId, policy],
    );
    return { policy };
  }

  // ─── Conventions ─────────────────────────────────────────────────────────

  listConventions(clinicId: string, includeInactive = false) {
    return this.conventionRepo.find({ where: { clinicId, ...(includeInactive ? {} : { isActive: true }) }, order: { name: 'ASC' } });
  }

  saveConvention(clinicId: string, dto: Partial<BillingConventionEntity>, id?: string) {
    const fields = {
      ...(dto.name !== undefined ? { name: String(dto.name).trim().slice(0, 150) } : {}),
      ...(dto.type !== undefined ? { type: ['CNAS', 'CASNOS', 'COMPANY', 'MUTUAL', 'OTHER'].includes(dto.type) ? dto.type : 'OTHER' } : {}),
      ...(dto.coveragePct !== undefined ? { coveragePct: Math.min(100, Math.max(0, Number(dto.coveragePct) || 0)) } : {}),
      ...(dto.capPerExam !== undefined ? { capPerExam: dto.capPerExam === null || (dto.capPerExam as any) === '' ? null : Math.max(0, Number(dto.capPerExam)) } : {}),
      ...(dto.isActive !== undefined ? { isActive: !!dto.isActive } : {}),
    };
    if (id) {
      return this.conventionRepo.findOne({ where: { id, clinicId } }).then(async (c) => {
        if (!c) throw new NotFoundException('Convention not found');
        Object.assign(c, fields);
        return this.conventionRepo.save(c);
      });
    }
    if (!fields.name) throw new BadRequestException('name is required');
    return this.conventionRepo.save(this.conventionRepo.create({ ...fields, clinicId }));
  }

  // ─── Pricing ─────────────────────────────────────────────────────────────

  /** What the exam costs and how it splits between convention and patient. */
  async quote(clinicId: string, orderId: string, examId?: string, conventionId?: string | null) {
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Exam not found');
    const exam = await this.resolveExam(clinicId, order, examId);
    const price = exam?.price ?? null;
    let covered = 0;
    let convention: BillingConventionEntity | null = null;
    if (conventionId && price !== null) {
      convention = await this.conventionRepo.findOne({ where: { id: conventionId, clinicId, isActive: true } });
      if (!convention) throw new BadRequestException('Unknown convention');
      covered = (price * convention.coveragePct) / 100;
      if (convention.capPerExam !== null) covered = Math.min(covered, convention.capPerExam);
      covered = Math.round(covered * 100) / 100;
    }
    const [invoice] = await this.dataSource.query(
      `SELECT id, status, total_amount AS total, paid_amount AS paid FROM billing_invoice WHERE order_id = $1 AND status <> 'CANCELLED' LIMIT 1`,
      [orderId],
    ).catch(() => []);
    return {
      examId: exam?.id ?? null,
      examName: exam?.name ?? null,
      price,
      conventionId: convention?.id ?? null,
      conventionAmount: covered,
      patientAmount: price === null ? null : Math.max(0, Math.round((price - covered) * 100) / 100),
      invoice: invoice ? { id: invoice.id, status: invoice.status, total: Number(invoice.total), paid: Number(invoice.paid) } : null,
    };
  }

  private async resolveExam(clinicId: string, order: AncillaryOrderEntity, examId?: string) {
    const id = examId || order.examId;
    if (!id) return null;
    const exam = await this.examRepo.findOne({ where: { id, clinicId } });
    if (!exam) throw new BadRequestException('Unknown exam for this center');
    return exam;
  }

  // ─── Check-in charge ─────────────────────────────────────────────────────

  /**
   * Called by check-in before the ticket is issued. With PAY_AT_CHECKIN the
   * exam must have a price and be paid (or explicitly "pay later"); with
   * PAY_AT_COMPLETION the invoice is prepared and collected after the exam.
   * Idempotent: an exam already invoiced is not invoiced again.
   */
  async chargeAtCheckIn(clinicId: string, orderId: string, userId: string, pay: CheckInPayment = {}) {
    const policy = await this.getPolicy(clinicId);
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Exam not found');

    const exam = await this.resolveExam(clinicId, order, pay.examId);
    if (exam && order.examId !== exam.id) await this.orderRepo.update(order.id, { examId: exam.id } as any);

    const [existing] = await this.dataSource.query(
      `SELECT id, status FROM billing_invoice WHERE order_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [order.id],
    );
    if (existing && existing.status !== invoice_status.CANCELLED) {
      if (policy === 'PAY_AT_CHECKIN' && !pay.payLater && [invoice_status.FINALIZED, invoice_status.PARTIALLY_PAID].includes(existing.status)) {
        await this.collect(clinicId, existing.id, userId, pay);
      }
      return { invoiceId: existing.id, policy };
    }
    if (existing) {
      // Cancelled earlier: free the one-invoice-per-exam slot for the new invoice.
      await this.dataSource.query(`UPDATE billing_invoice SET order_id = NULL WHERE id = $1`, [existing.id]);
    }

    if (!exam) {
      if (policy === 'PAY_AT_CHECKIN') throw new BadRequestException('Choose the exam from the catalog to bill it.');
      return { invoiceId: null, policy };
    }
    if (exam.price === null || exam.price === undefined) {
      if (policy === 'PAY_AT_CHECKIN') {
        throw new BadRequestException(`No price is set for "${exam.name}". Set it in Center setup > Exams.`);
      }
      return { invoiceId: null, policy };
    }

    const q = await this.quote(clinicId, orderId, exam.id, pay.conventionId ?? null);
    const invoice = await this.billing.createInvoice(clinicId, userId, {
      patientId: order.patientId,
      branchId: order.branchId ?? undefined,
      taxType: TaxType.EXEMPT,
      isTaxExempt: true,
      taxRate: 0,
      notes: order.accessionNumber,
    } as any);
    await this.dataSource.query(
      `UPDATE billing_invoice SET order_id = $1, convention_id = $2, insurance_coverage = $3 WHERE id = $4`,
      [order.id, q.conventionId, q.conventionAmount, invoice.id],
    );
    await this.billing.addItem(clinicId, invoice.id, {
      description: `${exam.name} (${order.accessionNumber})`,
      unitPrice: Number(exam.price),
      quantity: 1,
      sourceType: 'ORDER',
      sourceId: order.id,
    } as any);
    const finalized = await this.billing.finalizeInvoice(clinicId, invoice.id, userId);

    if (policy === 'PAY_AT_CHECKIN' && !pay.payLater && Number(finalized.totalAmount) > 0) {
      await this.collect(clinicId, invoice.id, userId, pay);
    } else if (Number(finalized.totalAmount) === 0) {
      // Fully covered by the convention: nothing to collect from the patient.
      await this.dataSource.query(`UPDATE billing_invoice SET status = 'PAID' WHERE id = $1`, [invoice.id]);
    }
    this.logger.log(`Exam ${order.accessionNumber} invoiced (${invoice.id}, policy ${policy})`);
    return { invoiceId: invoice.id, policy };
  }

  /** Records a payment on an invoice (defaults to the full balance). */
  async collect(clinicId: string, invoiceId: string, userId: string, pay: Pick<CheckInPayment, 'amount' | 'method' | 'reference'>) {
    const inv = await this.billing.findInvoice(clinicId, invoiceId);
    const balance = Math.round((Number(inv.totalAmount) - Number(inv.paidAmount)) * 100) / 100;
    if (balance <= 0) return inv;
    const amount = pay.amount !== undefined && pay.amount !== null ? Number(pay.amount) : balance;
    if (!(amount > 0) || amount > balance + 0.001) throw new BadRequestException(`Amount must be between 0 and ${balance}`);
    await this.billing.recordPayment(clinicId, invoiceId, userId, {
      amount,
      method: pay.method ?? payment_method.CASH,
      reference: pay.reference,
    } as any);
    return this.billing.findInvoice(clinicId, invoiceId);
  }

  // ─── Cashier views ───────────────────────────────────────────────────────

  /** Invoices of a day + payments by method (cash closing). */
  async day(clinicId: string, day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    const invoices = await this.dataSource.query(
      `SELECT i.id, i.invoice_number AS "invoiceNumber", i.status, i.total_amount::float AS total, i.paid_amount::float AS paid,
              i.insurance_coverage::float AS "conventionAmount", i.convention_id AS "conventionId", c.name AS "conventionName",
              i.created_at AS "createdAt", i.patient_id AS "patientId",
              o.accession_number AS "accessionNumber", e.name AS "examName"
       FROM billing_invoice i
       LEFT JOIN ancillary_order o ON o.id = i.order_id
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       LEFT JOIN billing_convention c ON c.id = i.convention_id
       WHERE i.clinic_id = $1 AND i.order_id IS NOT NULL AND i.deleted_at IS NULL
         AND i.created_at >= $2::date AND i.created_at < ($2::date + interval '1 day')
       ORDER BY i.created_at DESC`,
      [clinicId, day],
    );
    const payments = await this.dataSource.query(
      `SELECT p.method, SUM(p.amount)::float AS total, COUNT(*)::int AS count
       FROM billing_payment p JOIN billing_invoice i ON i.id = p.invoice_id
       WHERE i.clinic_id = $1 AND p.status = 'COMPLETED'
         AND p.paid_at >= $2::date AND p.paid_at < ($2::date + interval '1 day')
       GROUP BY p.method ORDER BY p.method`,
      [clinicId, day],
    );
    await attachPatientNames(this.patientRepo, invoices);
    return { invoices, payments };
  }

  /** Exam invoices over a period (Invoices tab). */
  async invoices(clinicId: string, from: string, to: string, status?: string) {
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(from || '') || !re.test(to || '')) throw new BadRequestException('from and to must be YYYY-MM-DD');
    const params: any[] = [clinicId, from, to];
    let statusSql = '';
    if (status && status !== 'ALL') {
      params.push(status);
      statusSql = `AND i.status::text = $4`;
    }
    const rows = await this.dataSource.query(
      `SELECT i.id, i.invoice_number AS "invoiceNumber", i.status, i.total_amount::float AS total, i.paid_amount::float AS paid,
              i.insurance_coverage::float AS "conventionAmount", c.name AS "conventionName",
              i.created_at AS "createdAt", i.patient_id AS "patientId",
              o.accession_number AS "accessionNumber", e.name AS "examName", d.modality::text AS modality
       FROM billing_invoice i
       LEFT JOIN ancillary_order o ON o.id = i.order_id
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       LEFT JOIN radiology_order_detail d ON d.order_id = o.id
       LEFT JOIN billing_convention c ON c.id = i.convention_id
       WHERE i.clinic_id = $1 AND i.order_id IS NOT NULL AND i.deleted_at IS NULL
         AND i.created_at >= $2::date AND i.created_at < ($3::date + interval '1 day') ${statusSql}
       ORDER BY i.created_at DESC LIMIT 1000`,
      params,
    );
    return attachPatientNames(this.patientRepo, rows);
  }

  /** Revenue report: per day, per exam type and per convention. */
  async report(clinicId: string, from: string, to: string) {
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(from || '') || !re.test(to || '')) throw new BadRequestException('from and to must be YYYY-MM-DD');
    const range = `i.clinic_id = $1 AND i.order_id IS NOT NULL AND i.deleted_at IS NULL AND i.status::text <> 'CANCELLED'
                   AND i.created_at >= $2::date AND i.created_at < ($3::date + interval '1 day')`;
    const [byDay, byModality, byConvention, payments] = await Promise.all([
      this.dataSource.query(
        `SELECT to_char(i.created_at, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count,
                SUM(i.total_amount)::float AS billed, SUM(i.insurance_coverage)::float AS covered
         FROM billing_invoice i WHERE ${range} GROUP BY 1 ORDER BY 1`, [clinicId, from, to]),
      this.dataSource.query(
        `SELECT COALESCE(d.modality::text, 'OTHER') AS modality, COUNT(*)::int AS count,
                SUM(i.total_amount)::float AS billed, SUM(i.insurance_coverage)::float AS covered
         FROM billing_invoice i
         LEFT JOIN radiology_order_detail d ON d.order_id = i.order_id
         WHERE ${range} GROUP BY 1 ORDER BY billed DESC NULLS LAST`, [clinicId, from, to]),
      this.dataSource.query(
        `SELECT c.id, c.name, COUNT(*)::int AS count, SUM(i.insurance_coverage)::float AS covered
         FROM billing_invoice i JOIN billing_convention c ON c.id = i.convention_id
         WHERE ${range} GROUP BY c.id, c.name ORDER BY covered DESC NULLS LAST`, [clinicId, from, to]),
      this.dataSource.query(
        `SELECT p.method, SUM(p.amount)::float AS total, COUNT(*)::int AS count
         FROM billing_payment p JOIN billing_invoice i ON i.id = p.invoice_id
         WHERE i.clinic_id = $1 AND i.order_id IS NOT NULL AND p.status = 'COMPLETED'
           AND p.paid_at >= $2::date AND p.paid_at < ($3::date + interval '1 day')
         GROUP BY p.method ORDER BY total DESC`, [clinicId, from, to]),
    ]);
    const sum = (rows: any[], k: string) => Math.round(rows.reduce((n, r) => n + Number(r[k] || 0), 0) * 100) / 100;
    return {
      from, to,
      totals: { exams: byDay.reduce((n: number, r: any) => n + r.count, 0), billed: sum(byDay, 'billed'), covered: sum(byDay, 'covered'), collected: sum(payments, 'total') },
      byDay, byModality, byConvention, payments,
    };
  }

  async unpaid(clinicId: string) {
    return this.dataSource.query(
      `SELECT i.id, i.invoice_number AS "invoiceNumber", i.status, i.total_amount::float AS total, i.paid_amount::float AS paid,
              i.created_at AS "createdAt", i.patient_id AS "patientId", o.accession_number AS "accessionNumber", e.name AS "examName"
       FROM billing_invoice i
       LEFT JOIN ancillary_order o ON o.id = i.order_id
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       WHERE i.clinic_id = $1 AND i.order_id IS NOT NULL AND i.deleted_at IS NULL
         AND i.status IN ('FINALIZED','PARTIALLY_PAID','OVERDUE')
       ORDER BY i.created_at ASC LIMIT 300`,
      [clinicId],
    ).then((rows: any[]) => attachPatientNames(this.patientRepo, rows));
  }

  /** What a convention owes for a month (to send its statement). */
  async conventionStatement(clinicId: string, conventionId: string, month: string) {
    if (!/^\d{4}-\d{2}$/.test(month || '')) throw new BadRequestException('month must be YYYY-MM');
    const convention = await this.conventionRepo.findOne({ where: { id: conventionId, clinicId } });
    if (!convention) throw new NotFoundException('Convention not found');
    const rows = await this.dataSource.query(
      `SELECT i.id, i.invoice_number AS "invoiceNumber", i.created_at AS "createdAt", i.patient_id AS "patientId",
              i.subtotal::float AS price, i.insurance_coverage::float AS covered,
              o.accession_number AS "accessionNumber", e.name AS "examName"
       FROM billing_invoice i
       LEFT JOIN ancillary_order o ON o.id = i.order_id
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       WHERE i.clinic_id = $1 AND i.convention_id = $2 AND i.status <> 'CANCELLED' AND i.deleted_at IS NULL
         AND i.created_at >= ($3 || '-01')::date AND i.created_at < (($3 || '-01')::date + interval '1 month')
       ORDER BY i.created_at ASC`,
      [clinicId, conventionId, month],
    );
    await attachPatientNames(this.patientRepo, rows);
    const total = rows.reduce((n: number, r: any) => n + Number(r.covered || 0), 0);
    return { convention, month, rows, total: Math.round(total * 100) / 100 };
  }
}
