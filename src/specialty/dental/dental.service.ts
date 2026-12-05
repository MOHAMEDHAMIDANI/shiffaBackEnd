import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThan, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  CreateScanDto,
  CreateTreatmentPlanDto,
  EndoDto,
  ImplantDto,
  PerioChartDto,
  PlanProcedureDto,
  UpdateEndoDto,
  UpdateImplantDto,
  UpdateScanDto,
  UpdateTreatmentPlanDto,
} from './dto/dental.dto';
import { normalizePerio, perioSummary } from './perio';
import { BillingService } from '../../billing/billing.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { PatientAccessService } from '../../patient/patient-access.service';
import { TaxType } from '../../common/enum/all.enum';
import { ToothRecordEntity } from './entity/tooth-record.entity';
import { TreatmentPlanEntity } from './entity/treatment-plan.entity';
import { PerioChartEntity } from './entity/perio-chart.entity';
import { DentalScanEntity } from './entity/dental-scan.entity';
import { ImplantRegistryEntity } from './entity/implant-registry.entity';
import { EndoTreatmentEntity } from './entity/endo-treatment.entity';

const ADULT_TEETH = Array.from({ length: 32 }, (_, i) => i + 1); // 1 to 32 (Universal)
const PRIMARY_TEETH = [
  51, 52, 53, 54, 55, 61, 62, 63, 64, 65, 71, 72, 73, 74, 75, 81, 82, 83, 84,
  85,
];
const ALL_TEETH = [...ADULT_TEETH, ...PRIMARY_TEETH];

const TOOTH_STATUSES = [
  'healthy',
  'cavity',
  'filled',
  'crowned',
  'extracted',
  'implant',
  'root_canal',
  'bridge',
  'veneer',
  'cracked',
  'missing',
  'impacted',
];

/** Canal maps: canal name (MB, DB, P, D, L…) -> working length 5..40 mm / file sizes. */
function canals(dto: { workingLengths?: Record<string, unknown>; fileSizes?: Record<string, unknown> }) {
  const out: { workingLengths?: Record<string, number>; fileSizes?: Record<string, string[]> } = {};
  const name = (k: string) => {
    if (!/^[A-Za-z0-9]{1,4}$/.test(k)) throw new BadRequestException(`Unknown canal ${k}`);
    return k.toUpperCase();
  };
  if (dto.workingLengths) {
    out.workingLengths = {};
    for (const [k, v] of Object.entries(dto.workingLengths)) {
      if (typeof v !== 'number' || v < 5 || v > 40) throw new BadRequestException('Working length: 5..40 mm');
      out.workingLengths[name(k)] = Math.round(v * 10) / 10;
    }
  }
  if (dto.fileSizes) {
    out.fileSizes = {};
    for (const [k, v] of Object.entries(dto.fileSizes)) {
      if (!Array.isArray(v) || v.length > 12 || v.some((x) => typeof x !== 'string' || !/^[#A-Za-z0-9./-]{1,8}$/.test(x))) {
        throw new BadRequestException('File sizes: short labels expected');
      }
      out.fileSizes[name(k)] = v as string[];
    }
  }
  return out;
}

@Injectable()
export class DentalService {
  constructor(
    @InjectRepository(ToothRecordEntity)
    private readonly toothRepo: Repository<ToothRecordEntity>,
    @InjectRepository(TreatmentPlanEntity)
    private readonly planRepo: Repository<TreatmentPlanEntity>,
    @InjectRepository(PerioChartEntity)
    private readonly perioRepo: Repository<PerioChartEntity>,
    @InjectRepository(DentalScanEntity)
    private readonly scanRepo: Repository<DentalScanEntity>,
    @InjectRepository(ImplantRegistryEntity)
    private readonly implantRepo: Repository<ImplantRegistryEntity>,
    @InjectRepository(EndoTreatmentEntity)
    private readonly endoRepo: Repository<EndoTreatmentEntity>,
    private readonly dataSource: DataSource,
    private readonly billing: BillingService,
    private readonly access: PatientAccessService,
  ) {}

  // ════════════════════════════════════════════════════════════════
  //  TOOTH MAP
  // ════════════════════════════════════════════════════════════════

  /** Get all tooth records for a patient — the full mouth chart */
  async getTeeth(
    patientId: string,
    branchId: string,
  ): Promise<ToothRecordEntity[]> {
    return this.toothRepo.find({
      where: { patientId, branchId },
      order: { toothNumber: 'ASC' },
    });
  }

  /** Get or create a tooth record, then update its status */
  async upsertToothStatus(
    patientId: string,
    branchId: string,
    toothNumber: number,
    status: string,
    surfaces: Record<string, string>,
    recordedBy: string,
    visitId?: string,
    notes?: string,
  ): Promise<ToothRecordEntity> {
    if (!ALL_TEETH.includes(toothNumber)) {
      throw new BadRequestException(`Invalid tooth number: ${toothNumber}`);
    }
    if (!TOOTH_STATUSES.includes(status)) {
      throw new BadRequestException(
        `Invalid tooth status: ${status}. Valid: ${TOOTH_STATUSES.join(', ')}`,
      );
    }

    let record = await this.toothRepo.findOne({
      where: { patientId, toothNumber },
    });

    if (record) {
      // Log the status change in history
      const historyEntry = {
        date: new Date().toISOString(),
        previousStatus: record.status,
        newStatus: status,
        recordedBy,
        visitId: visitId || null,
        notes: notes || null,
        surfaces: surfaces || {},
      };
      record.history = [...(record.history || []), historyEntry];
      record.status = status;
      record.surfaces = surfaces;
      record.recordedBy = recordedBy;
      record.branchId = branchId;
      if (visitId) record.visitId = visitId;
      if (notes !== undefined) record.notes = notes;
    } else {
      record = this.toothRepo.create({
        patientId,
        branchId,
        toothNumber,
        isPrimaryTooth: PRIMARY_TEETH.includes(toothNumber),
        status,
        surfaces,
        recordedBy,
        visitId: visitId || null,
        notes: notes || null,
        history: [
          {
            date: new Date().toISOString(),
            previousStatus: null,
            newStatus: status,
            recordedBy,
            visitId: visitId || null,
            notes: notes || null,
            surfaces: surfaces || {},
          },
        ],
      });
    }

    return this.toothRepo.save(record);
  }

  /** Get the full history for a specific tooth */
  async getToothHistory(
    patientId: string,
    toothNumber: number,
  ): Promise<{ tooth: ToothRecordEntity | null }> {
    const tooth = await this.toothRepo.findOne({
      where: { patientId, toothNumber },
    });
    return { tooth };
  }

  // ════════════════════════════════════════════════════════════════
  //  TREATMENT PLANS
  //  Every lookup is scoped by patient AND branch: an id from another
  //  patient's chart is "not found", whatever the caller's access.
  // ════════════════════════════════════════════════════════════════

  /**
   * Which acts are on an invoice (not cancelled), read from the invoice lines themselves
   * (source DENTAL_ACT): the invoice is the reference, nothing to keep in sync on the plan.
   */
  private async billedActs(plans: TreatmentPlanEntity[]): Promise<Map<string, { invoiceId: string; invoiceNumber: string | null; invoiceStatus: string }>> {
    const ids = plans.flatMap((pl) => (pl.procedures ?? []).map((p: any) => p.id)).filter((id) => UUID_RE.test(String(id)));
    const out = new Map<string, { invoiceId: string; invoiceNumber: string | null; invoiceStatus: string }>();
    if (!ids.length) return out;
    const rows = await this.dataSource.query(
      `SELECT ii.source_id AS "actId", i.id AS "invoiceId", i.invoice_number AS "invoiceNumber", i.status AS "invoiceStatus"
         FROM billing_invoice_item ii JOIN billing_invoice i ON i.id = ii.invoice_id
        WHERE ii.source_type = 'DENTAL_ACT' AND ii.source_id = ANY($1::uuid[]) AND i.status <> 'CANCELLED' AND i.deleted_at IS NULL`,
      [ids],
    );
    for (const r of rows) out.set(r.actId, { invoiceId: r.invoiceId, invoiceNumber: r.invoiceNumber, invoiceStatus: r.invoiceStatus });
    return out;
  }

  /** Each act carries where it was billed (invoiceId / number / status), for the screen. */
  private async withBilling<T extends TreatmentPlanEntity | TreatmentPlanEntity[]>(plans: T): Promise<T> {
    const list = (Array.isArray(plans) ? plans : [plans]) as TreatmentPlanEntity[];
    const billed = await this.billedActs(list);
    for (const pl of list) {
      pl.procedures = (pl.procedures ?? []).map((p: any) => {
        const { invoiceId: _i, billedAt: _b, invoiceNumber: _n, invoiceStatus: _s, ...rest } = p;
        const b = billed.get(p.id);
        return b ? { ...rest, ...b } : rest;
      });
    }
    return plans;
  }

  async getPlans(patientId: string, branchId: string): Promise<TreatmentPlanEntity[]> {
    return this.withBilling(await this.planRepo.find({ where: { patientId, branchId }, order: { createdAt: 'DESC' } }));
  }

  async createPlan(patientId: string, branchId: string, createdBy: string, dto: CreateTreatmentPlanDto) {
    const plan = this.planRepo.create({ patientId, branchId, createdBy, title: dto.title, description: dto.description ?? null, status: dto.status ?? 'draft', priority: dto.priority ?? 'routine' });
    this.applyPlan(plan, dto, createdBy, new Set());
    return this.withBilling(await this.planRepo.save(plan));
  }

  async updatePlan(patientId: string, branchId: string, planId: string, userId: string, dto: UpdateTreatmentPlanDto) {
    const plan = await this.planRepo.findOne({ where: { id: planId, patientId, branchId } });
    if (!plan) throw new NotFoundException('Treatment plan not found');
    if (dto.title !== undefined) plan.title = dto.title;
    if (dto.description !== undefined) plan.description = dto.description || null;
    if (dto.status !== undefined) plan.status = dto.status;
    if (dto.priority !== undefined) plan.priority = dto.priority;
    this.applyPlan(plan, dto, userId, new Set((await this.billedActs([plan])).keys()));
    return this.withBilling(await this.planRepo.save(plan));
  }

  /** Procedures, totals, completion and consent are always derived here, never taken from the client. */
  private applyPlan(plan: TreatmentPlanEntity, dto: { procedures?: PlanProcedureDto[]; patientConsented?: boolean }, userId: string, billed: Set<string>) {
    if (dto.procedures) {
      const before = new Map((plan.procedures ?? []).map((p: any) => [p.id, p]));
      // An act already on an invoice stays done, at its price: the invoice is the reference.
      for (const prev of before.values() as Iterable<any>) {
        if (!billed.has(prev.id)) continue;
        const next = dto.procedures.find((p) => p.id === prev.id);
        if (!next || next.status !== 'completed' || Number(next.estimatedCost) !== Number(prev.estimatedCost)) {
          throw new BadRequestException('ACT_ALREADY_BILLED');
        }
      }
      plan.procedures = dto.procedures.map((p, i) => {
        const prev: any = (p.id && before.get(p.id)) || {};
        const status = p.status ?? 'pending';
        const done = status === 'completed';
        return {
          id: p.id && before.has(p.id) ? p.id : randomUUID(),
          toothNumber: p.toothNumber ?? null,
          teeth: p.teeth?.length ? [...new Set(p.teeth)] : undefined,
          code: p.code || undefined,
          procedureName: p.procedureName.trim(),
          description: p.description || undefined,
          estimatedCost: Math.round(p.estimatedCost * 100) / 100,
          insuranceCoverage: Math.min(p.insuranceCoverage ?? 0, p.estimatedCost),
          phase: p.phase ?? 1,
          sequenceOrder: i,
          estimatedDate: p.estimatedDate || undefined,
          status,
          completedAt: done ? (prev.completedAt ?? new Date().toISOString()) : undefined,
          completedBy: done ? (prev.completedBy ?? userId) : undefined,
          visitId: p.visitId ?? prev.visitId ?? undefined,
          notes: p.notes || undefined,
          priceListItemId: p.priceListItemId ?? undefined,
        };
      });
    }
    const counted = (plan.procedures ?? []).filter((p: any) => p.status !== 'skipped');
    const total = counted.reduce((s: number, p: any) => s + Number(p.estimatedCost || 0), 0);
    const cover = counted.reduce((s: number, p: any) => s + Number(p.insuranceCoverage || 0), 0);
    plan.totalEstimatedCost = Math.round(total * 100) / 100;
    plan.insuranceCoverage = Math.round(cover * 100) / 100;
    plan.patientCost = Math.round((total - cover) * 100) / 100;
    plan.completionPct = counted.length ? Math.round((counted.filter((p: any) => p.status === 'completed').length / counted.length) * 100) : 0;
    if (dto.patientConsented !== undefined && dto.patientConsented !== plan.patientConsented) {
      plan.patientConsented = dto.patientConsented;
      plan.consentedAt = dto.patientConsented ? new Date() : null;
    }
  }

  async getPlan(patientId: string, branchId: string, planId: string): Promise<TreatmentPlanEntity> {
    const plan = await this.planRepo.findOne({ where: { id: planId, patientId, branchId } });
    if (!plan) throw new NotFoundException('Treatment plan not found');
    return this.withBilling(plan);
  }

  /** Facility owning a branch (billing is per facility). */
  async facilityOf(branchId: string): Promise<string> {
    const [b] = await this.dataSource.query(`SELECT clinic_id AS "clinicId" FROM clinic_branch WHERE id = $1`, [branchId]);
    if (!b?.clinicId) throw new NotFoundException('Branch not found');
    return b.clinicId;
  }

  /** The facility's price list (dental fees come from there). */
  async priceList(branchId: string) {
    const rows = await this.billing.getPriceList(await this.facilityOf(branchId), branchId);
    return rows.map((r) => ({ id: r.id, serviceName: r.serviceName, serviceCode: r.serviceCode, unitPrice: Number(r.unitPrice), currency: r.currency }));
  }

  async deletePlan(patientId: string, branchId: string, planId: string) {
    const plan = await this.getPlan(patientId, branchId, planId);
    if ((plan.procedures ?? []).some((p: any) => p.invoiceId)) {
      throw new BadRequestException('ACT_ALREADY_BILLED');
    }
    if (plan.status !== 'draft' && plan.status !== 'cancelled') {
      throw new BadRequestException('Only a draft or cancelled plan can be deleted');
    }
    await this.planRepo.remove(plan);
  }

  // ════════════════════════════════════════════════════════════════
  //  PERIODONTAL CHARTING
  // ════════════════════════════════════════════════════════════════

  async getPerioCharts(patientId: string, branchId: string) {
    const rows = await this.perioRepo.find({ where: { patientId, branchId }, order: { createdAt: 'DESC' } });
    return rows.map((r) => ({ ...r, summary: perioSummary(r as any) }));
  }

  async createPerioChart(patientId: string, branchId: string, recordedBy: string, dto: PerioChartDto) {
    const data = normalizePerio(dto);
    const chart = this.perioRepo.create({ patientId, branchId, recordedBy, visitId: dto.visitId ?? null, notes: dto.notes ?? null, ...data });
    const saved = await this.perioRepo.save(chart);
    return { ...saved, summary: perioSummary(saved as any) };
  }

  /** A chart and the one before it (for the comparison on paper). */
  async perioWithPrevious(patientId: string, branchId: string, chartId: string) {
    const chart = await this.perioRepo.findOne({ where: { id: chartId, patientId, branchId } });
    if (!chart) throw new NotFoundException('Periodontal chart not found');
    const previous = await this.perioRepo.findOne({
      where: { patientId, branchId, createdAt: LessThan(chart.createdAt) },
      order: { createdAt: 'DESC' },
    });
    return { chart, previous };
  }

  /** A chart is corrected by its author only. */
  async updatePerioChart(patientId: string, branchId: string, chartId: string, userId: string, dto: PerioChartDto) {
    const chart = await this.perioRepo.findOne({ where: { id: chartId, patientId, branchId } });
    if (!chart) throw new NotFoundException('Periodontal chart not found');
    if (chart.recordedBy !== userId) throw new ForbiddenException('Only the author can change this chart');
    Object.assign(chart, normalizePerio(dto), { notes: dto.notes ?? null });
    const saved = await this.perioRepo.save(chart);
    return { ...saved, summary: perioSummary(saved as any) };
  }

  async deletePerioChart(patientId: string, branchId: string, chartId: string, userId: string) {
    const chart = await this.perioRepo.findOne({ where: { id: chartId, patientId, branchId } });
    if (!chart) throw new NotFoundException('Periodontal chart not found');
    if (chart.recordedBy !== userId) throw new ForbiddenException('Only the author can delete this chart');
    await this.perioRepo.remove(chart);
  }

  // ════════════════════════════════════════════════════════════════
  //  DENTAL SCANS / X-RAYS
  //  The file is a medical document of the patient (encrypted, access-checked,
  //  opened with the document viewer); the scan row files it in the chart.
  // ════════════════════════════════════════════════════════════════

  async getScans(patientId: string, branchId: string) {
    const rows = await this.scanRepo.find({ where: { patientId, branchId }, order: { createdAt: 'DESC' } });
    return rows.map((r) => this.scanOut(r));
  }

  private scanOut(s: DentalScanEntity) {
    const documentId = s.storageKey?.startsWith('doc:') ? s.storageKey.slice(4) : null;
    const { storageKey: _k, shareToken: _t, shareTokenExpiresAt: _e, ...rest } = s as any;
    return { ...rest, documentId };
  }

  private async findScan(patientId: string, branchId: string, scanId: string) {
    const scan = await this.scanRepo.findOne({ where: { id: scanId, patientId, branchId } });
    if (!scan) throw new NotFoundException('Dental scan not found');
    return scan;
  }

  async getScan(patientId: string, branchId: string, scanId: string) {
    return this.scanOut(await this.findScan(patientId, branchId, scanId));
  }

  async createScan(patientId: string, branchId: string, recordedBy: string, dto: CreateScanDto) {
    const [doc] = await this.dataSource.query(
      `SELECT d.id, d.file_size AS "fileSize", d.file_extension AS "ext"
         FROM medical_document d
         LEFT JOIN patient p ON p.id = $2
        WHERE d.id = $1 AND (d.patient_id = $2 OR (d.patient_id IS NULL AND d.user_id = p.user_id))`,
      [dto.documentId, patientId],
    );
    if (!doc) throw new BadRequestException('This document is not in the patient file');
    const ext = String(doc.ext || '').replace('.', '').toLowerCase();
    const scan = this.scanRepo.create({
      patientId,
      branchId,
      recordedBy,
      visitId: dto.visitId ?? null,
      scanType: dto.scanType,
      fileType: (ext === 'dcm' ? 'DICOM' : ext.toUpperCase() || 'FILE').slice(0, 10),
      scannerBrand: dto.scannerBrand ?? null,
      title: dto.title ?? null,
      storageKey: `doc:${doc.id}`,
      originalFilename: dto.title || `${dto.scanType}.${ext || 'bin'}`,
      fileSizeBytes: Number(doc.fileSize) || 0,
      mimeType: null,
      linkedToothNumbers: dto.linkedToothNumbers?.length ? [...new Set(dto.linkedToothNumbers)] : null,
    });
    return this.scanOut(await this.scanRepo.save(scan));
  }

  async updateScan(patientId: string, branchId: string, scanId: string, dto: UpdateScanDto) {
    const scan = await this.findScan(patientId, branchId, scanId);
    if (dto.scanType !== undefined) scan.scanType = dto.scanType;
    if (dto.title !== undefined) scan.title = dto.title || null;
    if (dto.linkedToothNumbers !== undefined) scan.linkedToothNumbers = dto.linkedToothNumbers.length ? [...new Set(dto.linkedToothNumbers)] : null;
    if (dto.annotations !== undefined) scan.annotations = dto.annotations;
    return this.scanOut(await this.scanRepo.save(scan));
  }

  /** Removes the chart entry; the document itself stays in the patient file. */
  async deleteScan(patientId: string, branchId: string, scanId: string): Promise<void> {
    await this.scanRepo.remove(await this.findScan(patientId, branchId, scanId));
  }

  // ════════════════════════════════════════════════════════════════
  //  IMPLANT / MATERIALS REGISTRY
  // ════════════════════════════════════════════════════════════════

  async getImplants(patientId: string, branchId: string): Promise<ImplantRegistryEntity[]> {
    return this.implantRepo.find({ where: { patientId, branchId }, order: { placedDate: 'DESC' } });
  }

  async createImplant(patientId: string, branchId: string, recordedBy: string, dto: ImplantDto) {
    const implant = this.implantRepo.create({ ...(dto as any), patientId, branchId, recordedBy, status: dto.status ?? 'active' } as Partial<ImplantRegistryEntity>);
    return this.implantRepo.save(implant);
  }

  async updateImplant(patientId: string, branchId: string, implantId: string, dto: UpdateImplantDto) {
    const implant = await this.implantRepo.findOne({ where: { id: implantId, patientId, branchId } });
    if (!implant) throw new NotFoundException('Implant record not found');
    Object.assign(implant, dto);
    return this.implantRepo.save(implant);
  }

  // ════════════════════════════════════════════════════════════════
  //  ENDODONTICS
  // ════════════════════════════════════════════════════════════════

  async getEndoTreatments(patientId: string, branchId: string): Promise<EndoTreatmentEntity[]> {
    return this.endoRepo.find({ where: { patientId, branchId }, order: { createdAt: 'DESC' } });
  }

  async createEndoTreatment(patientId: string, branchId: string, recordedBy: string, dto: EndoDto) {
    const treatment = this.endoRepo.create({ ...(dto as any), ...canals(dto), patientId, branchId, recordedBy } as Partial<EndoTreatmentEntity>);
    return this.endoRepo.save(treatment);
  }

  async updateEndoTreatment(patientId: string, branchId: string, treatmentId: string, dto: UpdateEndoDto) {
    const treatment = await this.endoRepo.findOne({ where: { id: treatmentId, patientId, branchId } });
    if (!treatment) throw new NotFoundException('Endo treatment not found');
    Object.assign(treatment, dto, canals(dto));
    return this.endoRepo.save(treatment);
  }

  // ════════════════════════════════════════════════════════════════
  //  ANALYTICS
  // ════════════════════════════════════════════════════════════════

  async getAnalytics(branchId: string) {
    const [totalTeeth, totalPlans, totalScans, totalImplants] =
      await Promise.all([
        this.toothRepo.count({ where: { branchId } }),
        this.planRepo.count({ where: { branchId } }),
        this.scanRepo.count({ where: { branchId } }),
        this.implantRepo.count({ where: { branchId } }),
      ]);

    // Tooth status distribution
    const statusDistribution = await this.toothRepo
      .createQueryBuilder('t')
      .select('t.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('t.branch_id = :branchId', { branchId })
      .groupBy('t.status')
      .getRawMany();

    // Treatment plan completion stats
    const planStats = await this.planRepo
      .createQueryBuilder('p')
      .select('p.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('p.branch_id = :branchId', { branchId })
      .groupBy('p.status')
      .getRawMany();

    return {
      totalTeeth,
      totalPlans,
      totalScans,
      totalImplants,
      statusDistribution,
      planStats,
    };
  }
}
