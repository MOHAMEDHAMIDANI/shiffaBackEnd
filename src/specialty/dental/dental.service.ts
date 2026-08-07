import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
  // ════════════════════════════════════════════════════════════════

  async getPlans(
    patientId: string,
    branchId: string,
  ): Promise<TreatmentPlanEntity[]> {
    return this.planRepo.find({
      where: { patientId, branchId },
      order: { createdAt: 'DESC' },
    });
  }

  async createPlan(
    data: Partial<TreatmentPlanEntity>,
  ): Promise<TreatmentPlanEntity> {
    const plan = this.planRepo.create(data);
    return this.planRepo.save(plan);
  }

  async updatePlan(
    planId: string,
    branchId: string,
    updates: Partial<TreatmentPlanEntity>,
  ): Promise<TreatmentPlanEntity> {
    const plan = await this.planRepo.findOne({
      where: { id: planId, branchId },
    });
    if (!plan) throw new NotFoundException('Treatment plan not found');
    Object.assign(plan, updates);

    // Recalculate completion percentage
    if (plan.procedures && plan.procedures.length > 0) {
      const completed = plan.procedures.filter(
        (p: any) => p.status === 'completed',
      ).length;
      plan.completionPct = Math.round(
        (completed / plan.procedures.length) * 100,
      );
    }

    return this.planRepo.save(plan);
  }

  async getPlan(
    planId: string,
    branchId: string,
  ): Promise<TreatmentPlanEntity> {
    const plan = await this.planRepo.findOne({
      where: { id: planId, branchId },
    });
    if (!plan) throw new NotFoundException('Treatment plan not found');
    return plan;
  }

  // ════════════════════════════════════════════════════════════════
  //  PERIODONTAL CHARTING
  // ════════════════════════════════════════════════════════════════

  async getPerioCharts(
    patientId: string,
    branchId: string,
  ): Promise<PerioChartEntity[]> {
    return this.perioRepo.find({
      where: { patientId, branchId },
      order: { createdAt: 'DESC' },
    });
  }

  async createPerioChart(
    data: Partial<PerioChartEntity>,
  ): Promise<PerioChartEntity> {
    const chart = this.perioRepo.create(data);
    return this.perioRepo.save(chart);
  }

  // ════════════════════════════════════════════════════════════════
  //  DENTAL SCANS (3D + 2D)
  // ════════════════════════════════════════════════════════════════

  async getScans(
    patientId: string,
    branchId: string,
  ): Promise<DentalScanEntity[]> {
    return this.scanRepo.find({
      where: { patientId, branchId },
      order: { createdAt: 'DESC' },
    });
  }

  async getScan(scanId: string, branchId: string): Promise<DentalScanEntity> {
    const scan = await this.scanRepo.findOne({
      where: { id: scanId, branchId },
    });
    if (!scan) throw new NotFoundException('Dental scan not found');
    return scan;
  }

  async createScan(data: Partial<DentalScanEntity>): Promise<DentalScanEntity> {
    const scan = this.scanRepo.create(data);
    return this.scanRepo.save(scan);
  }

  async deleteScan(scanId: string, branchId: string): Promise<void> {
    const scan = await this.scanRepo.findOne({
      where: { id: scanId, branchId },
    });
    if (!scan) throw new NotFoundException('Dental scan not found');
    await this.scanRepo.remove(scan);
  }

  async updateScanAnnotations(
    scanId: string,
    branchId: string,
    annotations: Record<string, any>,
  ): Promise<DentalScanEntity> {
    const scan = await this.scanRepo.findOne({
      where: { id: scanId, branchId },
    });
    if (!scan) throw new NotFoundException('Dental scan not found');
    scan.annotations = annotations;
    return this.scanRepo.save(scan);
  }

  async generateShareToken(
    scanId: string,
    branchId: string,
    expiresInHours: number = 72,
  ): Promise<{ shareToken: string; expiresAt: Date }> {
    const scan = await this.scanRepo.findOne({
      where: { id: scanId, branchId },
    });
    if (!scan) throw new NotFoundException('Dental scan not found');

    const token = `share_${Date.now()}_${Math.random().toString(36).slice(2, 15)}`;
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

    scan.shareToken = token;
    scan.shareTokenExpiresAt = expiresAt;
    await this.scanRepo.save(scan);

    return { shareToken: token, expiresAt };
  }

  /** Public: get scan by share token (no auth required) */
  async getScanByShareToken(token: string): Promise<DentalScanEntity> {
    const scan = await this.scanRepo.findOne({ where: { shareToken: token } });
    if (!scan) throw new NotFoundException('Share link not found or expired');
    if (scan.shareTokenExpiresAt && scan.shareTokenExpiresAt < new Date()) {
      throw new BadRequestException('Share link has expired');
    }
    return scan;
  }

  // ════════════════════════════════════════════════════════════════
  //  IMPLANT / MATERIALS REGISTRY
  // ════════════════════════════════════════════════════════════════

  async getImplants(
    patientId: string,
    branchId: string,
  ): Promise<ImplantRegistryEntity[]> {
    return this.implantRepo.find({
      where: { patientId, branchId },
      order: { placedDate: 'DESC' },
    });
  }

  async createImplant(
    data: Partial<ImplantRegistryEntity>,
  ): Promise<ImplantRegistryEntity> {
    const implant = this.implantRepo.create(data);
    return this.implantRepo.save(implant);
  }

  async updateImplant(
    implantId: string,
    branchId: string,
    updates: Partial<ImplantRegistryEntity>,
  ): Promise<ImplantRegistryEntity> {
    const implant = await this.implantRepo.findOne({
      where: { id: implantId, branchId },
    });
    if (!implant) throw new NotFoundException('Implant record not found');
    Object.assign(implant, updates);
    return this.implantRepo.save(implant);
  }

  // ════════════════════════════════════════════════════════════════
  //  ENDODONTICS
  // ════════════════════════════════════════════════════════════════

  async getEndoTreatments(
    patientId: string,
    branchId: string,
  ): Promise<EndoTreatmentEntity[]> {
    return this.endoRepo.find({
      where: { patientId, branchId },
      order: { createdAt: 'DESC' },
    });
  }

  async createEndoTreatment(
    data: Partial<EndoTreatmentEntity>,
  ): Promise<EndoTreatmentEntity> {
    const treatment = this.endoRepo.create(data);
    return this.endoRepo.save(treatment);
  }

  async updateEndoTreatment(
    treatmentId: string,
    branchId: string,
    updates: Partial<EndoTreatmentEntity>,
  ): Promise<EndoTreatmentEntity> {
    const treatment = await this.endoRepo.findOne({
      where: { id: treatmentId, branchId },
    });
    if (!treatment) throw new NotFoundException('Endo treatment not found');
    Object.assign(treatment, updates);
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
