import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { BillingService, cents } from './billing.service';
import { InvoiceEntity } from './entity/invoice.entity';
import { PriceListEntity } from './entity/price_list.entity';
import { BillingPaymentEntity } from './entity/payment.entity';
import { invoice_status, TaxType } from 'src/common/enum/all.enum';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { resolveSpecialty } from 'src/specialty/catalog/specialty-catalog.service';
import { VisitLineDto, VisitLineUpdateDto } from './dto/billing.dto';
import { actsForSpecialty } from './acts-catalog/acts-catalog';

export interface VisitBillingContext {
  visitId: string;
  patientId: string;
  doctorId: string | null;
  branchId: string | null;
  clinicId: string;
  /** Specialty key of the visit's doctor (common acts, new acts' specialty). */
  specialty: string | null;
  isVisitDoctor: boolean;
  /** MANAGE_BILLING (owner, solo doctor, clinic admin, reception with the right). */
  canManage: boolean;
}

/**
 * The consultation's invoice: one per visit, built act by act from the facility's tariff list.
 * The visit's doctor may build, edit and finalize it (prices come from the list); a billing
 * manager may also change prices, add free lines and collect the money.
 */
@Injectable()
export class VisitBillingService {
  constructor(
    private readonly billing: BillingService,
    private readonly access: PatientAccessService,
    private readonly dataSource: DataSource,
    @InjectRepository(InvoiceEntity) private readonly invoiceRepo: Repository<InvoiceEntity>,
    @InjectRepository(PriceListEntity) private readonly priceRepo: Repository<PriceListEntity>,
    @InjectRepository(BillingPaymentEntity) private readonly paymentRepo: Repository<BillingPaymentEntity>,
  ) {}

  /** What the user may do in a facility's billing (screens hide what the server would refuse). */
  async rights(user: any, facilityId?: string | null) {
    const id = facilityId || user?.activeFacilityId || user?.clinicId;
    if (!id) return { canManage: false };
    const clinicId = await this.access.resolveToClinicId(String(id)).catch(() => null);
    if (!clinicId || !(await this.access.canAccessClinic(user, clinicId))) return { canManage: false };
    return { canManage: await this.access.hasFacilityPermission(user, clinicId, 'MANAGE_BILLING') };
  }

  async context(user: any, visitId: string): Promise<VisitBillingContext> {
    const [v] = await this.dataSource.query(
      `SELECT v.id, v.patient_id AS "patientId", v.doctor_id AS "doctorId", v.branch_id AS "branchId",
              v.clinic_id AS "clinicId", d.user_id AS "doctorUserId", d.specialization
         FROM visit v LEFT JOIN doctor d ON d.id = v.doctor_id
        WHERE v.id = $1`,
      [visitId],
    );
    if (!v) throw new NotFoundException('Visit not found');
    const clinicId = v.clinicId ?? (v.branchId ? await this.access.resolveToClinicId(v.branchId) : null);
    if (!clinicId) throw new BadRequestException('VISIT_HAS_NO_FACILITY');
    const isVisitDoctor = !!user?.sub && v.doctorUserId === user.sub;
    const canManage = await this.access.hasFacilityPermission(user, clinicId, 'MANAGE_BILLING');
    if (!isVisitDoctor && !canManage) throw new ForbiddenException('Only the doctor of this visit or billing staff');
    return {
      visitId,
      patientId: v.patientId,
      doctorId: v.doctorId,
      branchId: v.branchId,
      clinicId,
      specialty: resolveSpecialty(v.specialization),
      isVisitDoctor,
      canManage,
    };
  }

  /**
   * Everything the consultation needs: the visit's invoices (the open one first), each with
   * its lines and payments, plus what the user may do.
   */
  async get(user: any, visitId: string) {
    const ctx = await this.context(user, visitId);
    return this.view(ctx);
  }

  private async view(ctx: VisitBillingContext) {
    const invoices = await this.invoiceRepo.find({
      where: { visitId: ctx.visitId, clinicId: ctx.clinicId },
      relations: ['items'],
      order: { createdAt: 'DESC' },
    });
    const ids = invoices.map((i) => i.id);
    const payments = ids.length
      ? await this.paymentRepo.find({ where: { invoiceId: In(ids) }, order: { paidAt: 'ASC' } })
      : [];
    const withPayments = invoices.map((i) => ({
      ...i,
      items: [...(i.items ?? [])].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)),
      payments: payments.filter((p) => p.invoiceId === i.id),
    }));
    // the one being built, else the latest that is not cancelled
    const current =
      withPayments.find((i) => i.status === invoice_status.DRAFT) ??
      withPayments.find((i) => i.status !== invoice_status.CANCELLED) ??
      null;
    // the facility's acts (the one list of prices) and the specialty's common acts (suggestions)
    const tariffs = (await this.billing.getPriceList(ctx.clinicId, ctx.branchId ?? undefined)).map((a) => ({
      id: a.id,
      name: a.serviceName,
      code: a.serviceCode,
      price: Number(a.unitPrice),
      specialty: a.specialty,
      status: a.status,
      proposedByName: a.proposedByName ?? null,
    }));
    const acts = actsForSpecialty(ctx.specialty);
    const catalog = acts.map((a) => ({ code: a.code, label: a.label, meta: a.meta ?? null }));
    // dental acts are billed per tooth: the panel shows the tooth picker
    const dental = acts.slice(0, 5).some((a) => a.for.includes('@DENTAL'));
    return {
      invoice: current,
      others: withPayments.filter((i) => i.id !== current?.id),
      tariffs,
      catalog,
      dental,
      specialty: ctx.specialty,
      canManage: ctx.canManage,
      canCollect: ctx.canManage,
      branchId: ctx.branchId,
      clinicId: ctx.clinicId,
    };
  }

  /** The visit's open draft, created on the first act (none is created just by looking). */
  private async draft(ctx: VisitBillingContext, userId: string): Promise<InvoiceEntity> {
    const open = await this.invoiceRepo.findOne({
      where: { visitId: ctx.visitId, clinicId: ctx.clinicId, status: invoice_status.DRAFT },
      order: { createdAt: 'DESC' },
    });
    if (open) return open;
    return this.billing.createInvoice(ctx.clinicId, userId, {
      patientId: ctx.patientId,
      visitId: ctx.visitId,
      branchId: ctx.branchId ?? undefined,
      doctorId: ctx.doctorId ?? undefined,
      // medical acts are VAT-exempt
      taxType: TaxType.EXEMPT,
      isTaxExempt: true,
      taxRate: 0,
    } as any);
  }

  async addLine(user: any, visitId: string, dto: VisitLineDto) {
    const ctx = await this.context(user, visitId);
    const quantity = Math.max(1, Math.round(dto.quantity ?? 1));
    let line: { description: string; unitPrice: number; priceListItemId?: string };
    if (dto.priceListItemId) {
      const act = await this.priceRepo.findOne({ where: { id: dto.priceListItemId, clinicId: ctx.clinicId, isActive: true } });
      if (!act) throw new NotFoundException('ACT_NOT_IN_TARIFFS');
      line = { description: act.serviceName, unitPrice: Number(act.unitPrice), priceListItemId: act.id };
    } else if (dto.newAct) {
      const act = await this.billing.ensureAct(
        ctx.clinicId,
        user.sub,
        { ...dto.newAct, specialty: dto.newAct.specialty ?? ctx.specialty, branchId: ctx.branchId },
        ctx.canManage,
      );
      line = { description: act.serviceName, unitPrice: Number(act.unitPrice), priceListItemId: act.id };
    } else if (dto.description?.trim()) {
      if (!ctx.canManage) throw new ForbiddenException('FREE_LINE_NOT_ALLOWED');
      if (dto.unitPrice === undefined) throw new BadRequestException('ACT_PRICE_REQUIRED');
      line = { description: dto.description.trim(), unitPrice: cents(dto.unitPrice) / 100 };
    } else {
      throw new BadRequestException('ACT_REQUIRED');
    }
    const detail = dto.detail?.trim();
    if (detail) line.description = `${line.description} · ${detail}`.slice(0, 200);
    const invoice = await this.draft(ctx, user.sub);
    await this.billing.addItem(ctx.clinicId, invoice.id, { ...line, quantity });
    return this.view(ctx);
  }

  /**
   * A line that comes from a clinical module with its own price (a dental plan act agreed in
   * the estimate): billed once, thanks to (sourceType, sourceId).
   */
  async addSourcedLine(
    user: any,
    visitId: string,
    line: { description: string; unitPrice: number; sourceType: string; sourceId: string; priceListItemId?: string | null },
  ) {
    const ctx = await this.context(user, visitId);
    const [taken] = await this.dataSource.query(
      `SELECT 1 FROM billing_invoice_item ii JOIN billing_invoice i ON i.id = ii.invoice_id
        WHERE ii.source_type = $1 AND ii.source_id = $2 AND i.status <> 'CANCELLED' AND i.deleted_at IS NULL LIMIT 1`,
      [line.sourceType, line.sourceId],
    );
    if (taken) throw new BadRequestException('ACT_ALREADY_BILLED');
    const invoice = await this.draft(ctx, user.sub);
    await this.billing.addItem(ctx.clinicId, invoice.id, {
      description: line.description.slice(0, 200),
      unitPrice: cents(line.unitPrice) / 100,
      quantity: 1,
      priceListItemId: line.priceListItemId ?? undefined,
      sourceType: line.sourceType,
      sourceId: line.sourceId,
    });
    return this.view(ctx);
  }

  private async ownInvoice(ctx: VisitBillingContext, invoiceId: string) {
    const invoice = await this.invoiceRepo.findOne({ where: { id: invoiceId, visitId: ctx.visitId, clinicId: ctx.clinicId } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async updateLine(user: any, visitId: string, invoiceId: string, itemId: string, dto: VisitLineUpdateDto) {
    const ctx = await this.context(user, visitId);
    await this.ownInvoice(ctx, invoiceId);
    if ((dto.unitPrice !== undefined || dto.discountPct !== undefined) && !ctx.canManage) {
      throw new ForbiddenException('PRICE_LOCKED');
    }
    await this.billing.updateItem(ctx.clinicId, invoiceId, itemId, dto);
    return this.view(ctx);
  }

  async removeLine(user: any, visitId: string, invoiceId: string, itemId: string) {
    const ctx = await this.context(user, visitId);
    await this.ownInvoice(ctx, invoiceId);
    await this.billing.removeItem(ctx.clinicId, invoiceId, itemId);
    // an emptied draft disappears (it never had a number)
    const left = await this.dataSource.query(`SELECT 1 FROM billing_invoice_item WHERE invoice_id = $1 LIMIT 1`, [invoiceId]);
    if (!left.length) {
      await this.dataSource.query(`UPDATE billing_invoice SET deleted_at = now() WHERE id = $1 AND status = 'DRAFT' AND invoice_number IS NULL`, [invoiceId]);
    }
    return this.view(ctx);
  }

  async finalize(user: any, visitId: string, invoiceId: string) {
    const ctx = await this.context(user, visitId);
    await this.ownInvoice(ctx, invoiceId);
    await this.billing.finalizeInvoice(ctx.clinicId, invoiceId, user.sub);
    return this.view(ctx);
  }
}
