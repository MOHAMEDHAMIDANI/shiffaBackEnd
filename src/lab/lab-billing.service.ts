import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { BillingService } from 'src/billing/billing.service';
import { BillingConventionEntity } from 'src/radiology_booking/entity/billing_convention.entity';
import { RadiologyBillingService } from 'src/radiology_booking/radiology-billing.service';
import { TaxType } from 'src/common/enum/all.enum';
import { LabOrderService } from './lab-order.service';
import { LabScope } from './lab-scope.service';
import { conventionShare } from 'src/billing/convention-split';

/**
 * Lab billing (phase B3). Conventions (CNAS / CASNOS / companies), invoices,
 * payments, cash day and statements are the facility-generic ones already
 * used by radiology (RadiologyBillingService works per facility); only the
 * price of a lab request is lab-specific: the sum of the catalog prices of
 * its tests and panels.
 */
@Injectable()
export class LabBillingService {
  private readonly logger = new Logger(LabBillingService.name);

  constructor(
    @InjectRepository(BillingConventionEntity) private readonly conventions: Repository<BillingConventionEntity>,
    private readonly billing: BillingService,
    private readonly generic: RadiologyBillingService,
    private readonly orders: LabOrderService,
    private readonly dataSource: DataSource,
  ) {}

  get facility() {
    return this.generic;
  }

  /** Price lines of a request (one line per catalog entry: a panel or a test). */
  private async lines(orderId: string) {
    const rows: Array<{ catalog_item_id: string | null; label: string; price: string }> = await this.dataSource.query(
      `SELECT i.catalog_item_id,
              COALESCE(p.name_fr, t.name_fr) AS label,
              sum(i.price)::numeric AS price
         FROM lab_order_item i
         JOIN lab_test t ON t.id = i.test_id
         LEFT JOIN lab_panel p ON p.id = i.panel_id
        WHERE i.order_id = $1 AND i.status <> 'CANCELLED' AND i.catalog_item_id IS NOT NULL
        GROUP BY i.catalog_item_id, COALESCE(p.name_fr, t.name_fr)
        ORDER BY min(i.sort)`,
      [orderId],
    );
    return rows.map((r) => ({ catalogItemId: r.catalog_item_id, label: r.label, price: Number(r.price) }));
  }

  /** What the request costs and how it splits between the convention and the patient. */
  /**
   * Rows of the shared cashier (radiology queries): a lab request has no imaging exam, so its
   * label is the tests billed (invoice lines), and the patient name is given in one field.
   */
  async labelRows<T extends Record<string, any>>(rows: T[]): Promise<T[]> {
    const ids = rows.map((r) => r.id).filter(Boolean);
    if (!ids.length) return rows;
    const labels: Array<{ id: string; label: string }> = await this.dataSource.query(
      `SELECT invoice_id AS id, string_agg(description, ' · ' ORDER BY created_at) AS label
         FROM billing_invoice_item WHERE invoice_id = ANY($1) GROUP BY invoice_id`,
      [ids],
    );
    const byId = new Map(labels.map((l) => [l.id, l.label]));
    return rows.map((r) => ({
      ...r,
      examName: r.examName ?? byId.get(r.id) ?? null,
      patientName: r.patientName ?? ([r.lastName, r.firstName].filter(Boolean).join(' ') || null),
    }));
  }

  async quote(scope: LabScope, orderId: string, conventionId?: string | null) {
    await this.orders.ownOrder(scope, orderId);
    const lines = await this.lines(orderId);
    const total = Math.round(lines.reduce((s, l) => s + l.price, 0) * 100) / 100;
    let covered = 0;
    let convention: BillingConventionEntity | null = null;
    if (conventionId) {
      convention = await this.conventions.findOne({ where: { id: conventionId, clinicId: scope.clinicId, isActive: true } });
      if (!convention) throw new BadRequestException('Unknown convention');
      covered = conventionShare(total, convention.coveragePct, convention.capPerExam);
    }
    const [invoice] = await this.dataSource
      .query(
        `SELECT id, status, total_amount AS total, paid_amount AS paid FROM billing_invoice WHERE order_id = $1 AND status <> 'CANCELLED' AND deleted_at IS NULL LIMIT 1`,
        [orderId],
      )
      .catch(() => []);
    return {
      lines,
      total,
      conventionId: convention?.id ?? null,
      conventionAmount: covered,
      patientAmount: Math.max(0, Math.round((total - covered) * 100) / 100),
      invoice: invoice ? { id: invoice.id, status: invoice.status, total: Number(invoice.total), paid: Number(invoice.paid) } : null,
    };
  }

  /**
   * Reception cashier: invoice the request (once) and take the payment, or
   * leave it to pay later. The convention share is recorded on the invoice
   * (insurance_coverage) for the monthly convention statement.
   */
  async charge(
    scope: LabScope,
    orderId: string,
    userId: string,
    pay: { conventionId?: string | null; amount?: number; method?: string; reference?: string; payLater?: boolean },
  ) {
    const order = await this.orders.ownOrder(scope, orderId);
    // A charge interrupted half-way leaves a DRAFT invoice: start again from scratch.
    await this.dataSource.query(
      `DELETE FROM billing_invoice_item WHERE invoice_id IN (SELECT id FROM billing_invoice WHERE order_id = $1 AND status = 'DRAFT')`,
      [order.id],
    );
    await this.dataSource.query(`DELETE FROM billing_invoice WHERE order_id = $1 AND status = 'DRAFT'`, [order.id]);
    const q = await this.quote(scope, orderId, pay.conventionId ?? null);
    if (!q.lines.length) throw new BadRequestException('Receive the request (choose the tests) before billing it');
    if (q.invoice) {
      if (!pay.payLater && q.invoice.paid < q.invoice.total) {
        await this.generic.collect(scope.clinicId, q.invoice.id, userId, pay as any);
      }
      return this.quote(scope, orderId, pay.conventionId ?? null);
    }
    const invoice = await this.billing.createInvoice(scope.clinicId, userId, {
      patientId: order.patientId,
      branchId: order.destinationBranchId ?? order.branchId ?? undefined,
      taxType: TaxType.EXEMPT,
      isTaxExempt: true,
      taxRate: 0,
      notes: order.accessionNumber,
    } as any);
    await this.dataSource.query(
      `UPDATE billing_invoice SET order_id = $1, convention_id = $2, insurance_coverage = $3 WHERE id = $4`,
      [order.id, q.conventionId, q.conventionAmount, invoice.id],
    );
    for (const l of q.lines) {
      await this.billing.addItem(scope.clinicId, invoice.id, {
        description: `${l.label} (${order.accessionNumber})`,
        unitPrice: l.price,
        quantity: 1,
        // One line per catalog entry: (invoice, source) is unique, so the order id cannot be
        // the source of every line.
        sourceType: 'LAB_TEST',
        sourceId: l.catalogItemId ?? undefined,
      } as any);
    }
    const finalized = await this.billing.finalizeInvoice(scope.clinicId, invoice.id, userId);
    if (Number(finalized.totalAmount) === 0) {
      await this.dataSource.query(`UPDATE billing_invoice SET status = 'PAID' WHERE id = $1`, [invoice.id]);
    } else if (!pay.payLater) {
      await this.generic.collect(scope.clinicId, invoice.id, userId, pay as any);
    }
    this.logger.log(`Lab request ${order.accessionNumber} invoiced (${invoice.id})`);
    return this.quote(scope, orderId, pay.conventionId ?? null);
  }

  async assertOrder(scope: LabScope, orderId: string) {
    const o = await this.orders.ownOrder(scope, orderId);
    if (!o) throw new NotFoundException('Lab request not found');
  }
}
