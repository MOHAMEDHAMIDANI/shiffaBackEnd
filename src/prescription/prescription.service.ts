import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrescriptionRepository } from './prescription.repository';
import { PrescriptionItemService } from 'src/prescription_item/prescription_item.service';
import { PrescriptionHistoryService } from 'src/prescription_history/prescription_history.service';
import { ClinicMedicationStockRepository } from 'src/clinic_medication_stock/clinic_medication_stock.repository';
import { PrescriptionPdfService } from './services/prescription-pdf.service';
import { PrescriptionTemplateService } from 'src/prescription_template/prescription_template.service';
import { MedicationCatalogService } from 'src/medication_catalog/medication_catalog.service';
import { patientRepository } from 'src/patient/patient.repository';
import { CreatePrescriptionDto } from './dto/create-prescription.dto';
import { UpdatePrescriptionDto } from './dto/update-prescription.dto';
import { FilterPrescriptionDto } from './dto/filter-prescription.dto';
import { PrescriptionEntity } from './entity/prescription.entity';
import {
  prescription_status,
  NotificationChannel,
  clinic_member_source,
} from 'src/common/enum/all.enum';
import { ClinicMemberService } from 'src/clinic_member/clinic_member.service';

export interface AuditContext {
  performedBy: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * Safety warning returned when a legal guard is triggered but
 * the prescription can still proceed (non-blocking).
 */
export interface SafetyWarning {
  type: 'PSYCHOTROPIC_DURATION' | 'MIN_AGE' | 'PREGNANCY_RISK';
  message: string;
  messageFr: string;
  medication: string;
  severity: 'WARNING' | 'CRITICAL';
}

@Injectable()
export class PrescriptionService {
  private readonly logger = new Logger(PrescriptionService.name);

  constructor(
    private readonly prescriptionRepository: PrescriptionRepository,
    private readonly prescriptionItemService: PrescriptionItemService,
    private readonly prescriptionHistoryService: PrescriptionHistoryService,
    private readonly stockRepository: ClinicMedicationStockRepository,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
    private readonly pdfService: PrescriptionPdfService,
    private readonly templateService: PrescriptionTemplateService,
    private readonly medicationCatalogService: MedicationCatalogService,
    private readonly patientRepo: patientRepository,
    private readonly clinicMemberService: ClinicMemberService,
  ) {}

  // ─── Legal & Safety Guards (Decree 19-379) ────────────────

  /**
   * Validates prescription items against Algerian legal rules:
   * - Psychotropic medications limited to 90 days max (Decree 19-379)
   * - Age-restricted medications checked against patient DOB
   * - Pregnancy contraindications flagged
   */
  private async runLegalGuards(
    items: any[],
    patientId: string,
  ): Promise<SafetyWarning[]> {
    const warnings: SafetyWarning[] = [];

    // Resolve patient age
    let patientAge: number | null = null;
    try {
      const patient = await this.patientRepo.findPatientByUserId(patientId);
      if (patient?.dateOfBirth) {
        const dob = new Date(patient.dateOfBirth);
        const now = new Date();
        patientAge = now.getFullYear() - dob.getFullYear();
        const m = now.getMonth() - dob.getMonth();
        if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) {
          patientAge--;
        }
      }
    } catch {
      this.logger.warn(`Could not resolve patient age for user ${patientId}`);
    }

    for (const item of items) {
      if (!item.medicationId) continue;

      try {
        const med = await this.medicationCatalogService.findOne(
          item.medicationId,
        );

        // ── Psychotropic constraint (Decree 19-379: max 90 days) ──
        if (med.isPsychotropic && item.durationDays > 90) {
          throw new BadRequestException(
            `Le médicament psychotrope "${med.name}" ne peut pas être prescrit pour plus de 90 jours ` +
              `(Décret 19-379). Durée demandée: ${item.durationDays} jours.`,
          );
        }

        // ── Age guard ──
        if (
          med.minAge != null &&
          med.minAge > 0 &&
          patientAge !== null &&
          patientAge < med.minAge
        ) {
          warnings.push({
            type: 'MIN_AGE',
            message: `Patient age (${patientAge}) is below minimum age (${med.minAge}) for "${med.name}"`,
            messageFr: `L'âge du patient (${patientAge} ans) est inférieur à l'âge minimum (${med.minAge} ans) pour "${med.name}"`,
            medication: med.name,
            severity: 'CRITICAL',
          });
        }

        // ── Pregnancy contraindication flag ──
        if (med.isContraindicatedPregnancy) {
          warnings.push({
            type: 'PREGNANCY_RISK',
            message: `"${med.name}" is contraindicated during pregnancy`,
            messageFr: `"${med.name}" est contre-indiqué pendant la grossesse`,
            medication: med.name,
            severity: 'WARNING',
          });
        }
      } catch (e) {
        if (e instanceof BadRequestException) throw e;
        // Medication not found in catalog — skip guard
      }
    }

    return warnings;
  }

  // ─── Create ────────────────────────────────────────────────

  async createPrescription(
    dto: CreatePrescriptionDto,
    audit?: AuditContext,
  ): Promise<{ prescription: PrescriptionEntity; warnings: SafetyWarning[] }> {
    const { items, ...prescriptionData } = dto;

    // Auto-generate prescription number if not provided
    if (!prescriptionData.prescriptionNumber) {
      prescriptionData.prescriptionNumber = this.generatePrescriptionNumber();
    }

    // ── Run legal guards before persisting ──
    let warnings: SafetyWarning[] = [];
    if (items && items.length > 0) {
      warnings = await this.runLegalGuards(items, dto.userId);
      if (warnings.some((w) => w.severity === 'CRITICAL')) {
        this.logger.warn(
          `CRITICAL safety alert for patient ${dto.userId}: ${JSON.stringify(warnings.filter((w) => w.severity === 'CRITICAL'))}`,
        );
      }
    }

    const prescription = await this.prescriptionRepository.create(
      prescriptionData as any,
    );

    if (items && items.length > 0) {
      await this.prescriptionItemService.createItems(prescription.id, items);
    }

    try {
      await this.clinicMemberService.ensureMember({
        clinicId: prescription.clinicId,
        userId: prescription.userId ?? dto.userId,
        sourceType: clinic_member_source.PRESCRIPTION,
        sourceId: prescription.id,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to create clinic member record from prescription: ${error?.message || error}`,
      );
    }

    // If created from a template, increment its usage count
    if (dto.templateId) {
      try {
        await this.templateService.incrementUsage(dto.templateId);
      } catch (e) {
        this.logger.warn(`Failed to increment template usage: ${e.message}`);
      }
    }

    await this.prescriptionHistoryService.logAction(
      prescription.id,
      'CREATED',
      audit?.performedBy ?? dto.doctorId,
      'DOCTOR',
      { prescriptionNumber: prescription.prescriptionNumber },
      undefined,
      audit?.ipAddress,
      audit?.userAgent,
    );

    // Emit stock deduction event — stock is deducted immediately on doctor finalization
    if (items && items.length > 0) {
      this.eventEmitter.emit('prescription.created', {
        prescriptionId: prescription.id,
        clinicId: prescription.clinicId,
        items: items.map((item) => ({
          medicationId: item.medicationId,
          medicationName: item.medicationName,
          quantity: item.quantity,
        })),
      });
    }

    const full = await this.prescriptionRepository.findOne(prescription.id);

    // Emit notification event for patient
    this.eventEmitter.emit('prescription.created.notification', {
      eventName: 'prescription.created',
      prescriptionId: prescription.id,
      patientId: dto.userId,
      doctorId: dto.doctorId,
      channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
      context: {
        doctorName: '',
        medicationNames: items?.map((i) => i.medicationName) || [],
      },
      data: { prescriptionId: prescription.id },
    });

    return { prescription: full, warnings };
  }

  // ─── Create from Template ─────────────────────────────────

  async createFromTemplate(
    templateId: string,
    userId: string,
    doctorId: string,
    clinicId: string,
    appointmentId?: string,
    audit?: AuditContext,
  ) {
    const template = await this.templateService.findOne(templateId);

    const dto: CreatePrescriptionDto = {
      userId,
      doctorId,
      clinicId,
      appointmentId,
      prescriptionDate: new Date().toISOString().split('T')[0],
      prescriptionType: template.prescriptionType,
      diagnosis: template.diagnosis,
      notes: template.notes,
      isRenewable: template.isRenewable,
      numberOfRenewals: template.numberOfRenewals,
      validityPeriodDays: template.validityPeriodDays,
      isALD: (template as any).isALD ?? false,
      templateId,
      items: template.items?.map((item) => ({
        medicationId: item.medicationId,
        medicationName: item.medicationName,
        medicationNameAr: item.medicationNameAr,
        dosageForm: item.dosageForm,
        dosage: item.dosage,
        frequency: item.posology,
        route: item.route,
        quantity: item.quantity,
        unit: item.unit,
        qsp: item.qsp,
        durationDays: item.durationDays ?? template.defaultDurationDays ?? 30,
        instructions: item.instructions,
        instructionsAr: item.instructionsAr,
        isGenericAllowed: item.isGenericAllowed,
        sequenceNumber: item.sequenceNumber,
      })),
    } as any;

    return this.createPrescription(dto, audit);
  }

  // ─── Quick Clone (ALD / chronic renewal) ──────────────────

  async clonePrescription(
    id: string,
    audit?: AuditContext,
  ): Promise<{ prescription: PrescriptionEntity; warnings: SafetyWarning[] }> {
    const source = await this.prescriptionRepository.findOne(id);

    const dto: CreatePrescriptionDto = {
      userId: source.userId,
      doctorId: source.doctorId,
      clinicId: source.clinicId,
      prescriptionDate: new Date().toISOString().split('T')[0],
      prescriptionType: source.prescriptionType,
      diagnosis: source.diagnosis,
      notes: source.notes,
      allergies: source.allergies,
      refillsAllowed: source.refillsAllowed,
      isRenewable: source.isRenewable,
      numberOfRenewals: source.numberOfRenewals,
      validityPeriodDays: source.validityPeriodDays,
      isALD: source.isALD,
      templateId: source.templateId,
      items: source.items?.map((item) => ({
        medicationId: item.medicationId,
        medicationName: item.medicationName,
        medicationNameAr: item.medicationNameAr,
        dosageForm: item.dosageForm,
        dosage: item.dosage,
        frequency: item.frequency,
        route: item.route,
        quantity: item.quantity,
        unit: item.unit,
        qsp: item.qsp,
        durationDays: item.durationDays,
        instructions: item.instructions,
        instructionsAr: item.instructionsAr,
        isGenericAllowed: item.isGenericAllowed,
        sequenceNumber: item.sequenceNumber,
      })),
    } as any;

    const result = await this.createPrescription(dto, audit);

    await this.prescriptionHistoryService.logAction(
      result.prescription.id,
      'CLONED',
      audit?.performedBy ?? source.doctorId,
      'DOCTOR',
      { sourceId: id, sourcePrescriptionNumber: source.prescriptionNumber },
      undefined,
      audit?.ipAddress,
      audit?.userAgent,
    );

    return result;
  }

  // ─── Read ──────────────────────────────────────────────────

  async getPrescription(id: string): Promise<PrescriptionEntity> {
    return this.prescriptionRepository.findOne(id);
  }

  async getPrescriptionsByPatient(
    userId: string,
    filters?: FilterPrescriptionDto,
  ) {
    return this.prescriptionRepository.findByPatient(userId, filters);
  }

  async getPrescriptionsByDoctor(
    doctorId: string,
    filters?: FilterPrescriptionDto,
  ) {
    return this.prescriptionRepository.findByDoctor(doctorId, filters);
  }

  async getPrescriptionsByClinic(
    clinicId: string,
    filters?: FilterPrescriptionDto,
  ) {
    return this.prescriptionRepository.findByClinic(clinicId, filters);
  }

  async getPrescriptionByAppointment(
    appointmentId: string,
  ): Promise<PrescriptionEntity> {
    const prescription =
      await this.prescriptionRepository.findByAppointment(appointmentId);
    if (!prescription) {
      throw new NotFoundException('No prescription found for this appointment');
    }
    return prescription;
  }

  // ─── Update ────────────────────────────────────────────────

  async updatePrescription(
    id: string,
    dto: UpdatePrescriptionDto,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (prescription.status !== prescription_status.ACTIVE) {
      throw new BadRequestException('Can only update active prescriptions');
    }

    const { items, ...updateData } = dto;
    Object.assign(prescription, updateData);
    await this.prescriptionRepository.save(prescription);

    await this.prescriptionHistoryService.logAction(
      id,
      'UPDATED',
      audit.performedBy,
      'DOCTOR',
      updateData,
      undefined,
      audit.ipAddress,
      audit.userAgent,
    );

    return this.prescriptionRepository.findOne(id);
  }

  async cancelPrescription(
    id: string,
    reason: string | undefined,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (prescription.status !== prescription_status.ACTIVE) {
      throw new BadRequestException('Can only cancel active prescriptions');
    }

    prescription.status = prescription_status.CANCELLED;
    await this.prescriptionRepository.save(prescription);

    await this.prescriptionHistoryService.logAction(
      id,
      'CANCELLED',
      audit.performedBy,
      'DOCTOR',
      { reason },
      reason,
      audit.ipAddress,
      audit.userAgent,
    );

    return prescription;
  }

  async refillPrescription(
    id: string,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (
      prescription.status !== prescription_status.ACTIVE &&
      prescription.status !== prescription_status.REFILLED
    ) {
      throw new BadRequestException(
        'Can only refill active or previously refilled prescriptions',
      );
    }

    if (
      prescription.refillsAllowed == null ||
      prescription.refillsAllowed === 0
    ) {
      throw new BadRequestException('This prescription does not allow refills');
    }

    if (prescription.refillsUsed >= prescription.refillsAllowed) {
      throw new BadRequestException('Maximum number of refills reached');
    }

    prescription.refillsUsed += 1;
    prescription.status = prescription_status.REFILLED;
    await this.prescriptionRepository.save(prescription);

    await this.prescriptionHistoryService.logAction(
      id,
      'REFILLED',
      audit.performedBy,
      'DOCTOR',
      {
        refillsUsed: prescription.refillsUsed,
        refillsAllowed: prescription.refillsAllowed,
      },
      undefined,
      audit.ipAddress,
      audit.userAgent,
    );

    return prescription;
  }

  async dispensePrescription(
    id: string,
    dispensedBy: string,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (
      prescription.status !== prescription_status.ACTIVE &&
      prescription.status !== prescription_status.REFILLED
    ) {
      throw new BadRequestException(
        'Can only dispense active or refilled prescriptions',
      );
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      for (const item of prescription.items) {
        try {
          let stockEntry = null;

          if (item.medicationId) {
            stockEntry = await this.stockRepository.findByClinicAndMedicationId(
              prescription.clinicId,
              item.medicationId,
            );
          }

          if (!stockEntry) {
            stockEntry =
              await this.stockRepository.findByClinicAndMedicationName(
                prescription.clinicId,
                item.medicationName,
              );
          }

          if (stockEntry) {
            await this.stockRepository.deductStock(
              stockEntry.id,
              item.quantity,
            );
          } else {
            this.logger.warn(
              `No stock entry found for medication "${item.medicationName}" in clinic ${prescription.clinicId}. Skipping stock deduction.`,
            );
          }
        } catch (error) {
          this.logger.warn(
            `Failed to deduct stock for medication "${item.medicationName}": ${error.message}`,
          );
        }
      }

      prescription.isDispensed = true;
      prescription.dispensedAt = new Date();
      prescription.dispensedBy = dispensedBy;
      prescription.status = prescription_status.FILLED;
      await queryRunner.manager.save(prescription);

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }

    await this.prescriptionHistoryService.logAction(
      id,
      'DISPENSED',
      audit.performedBy,
      'PHARMACIST',
      { dispensedBy },
      undefined,
      audit.ipAddress,
      audit.userAgent,
    );

    return prescription;
  }

  async markAsPrinted(
    id: string,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    prescription.isPrinted = true;
    prescription.printedAt = new Date();
    await this.prescriptionRepository.save(prescription);

    await this.prescriptionHistoryService.logAction(
      id,
      'PRINTED',
      audit.performedBy,
      'DOCTOR',
      undefined,
      undefined,
      audit.ipAddress,
      audit.userAgent,
    );

    return prescription;
  }

  async getHistory(prescriptionId: string) {
    await this.prescriptionRepository.findOne(prescriptionId);
    return this.prescriptionHistoryService.getHistory(prescriptionId);
  }

  async checkExpiredPrescriptions(): Promise<number> {
    const expired = await this.prescriptionRepository.findExpired();
    for (const prescription of expired) {
      prescription.status = prescription_status.EXPIRED;
      await this.prescriptionRepository.save(prescription);

      await this.prescriptionHistoryService.logAction(
        prescription.id,
        'EXPIRED',
        'SYSTEM',
        'SYSTEM',
        { previousStatus: prescription_status.ACTIVE },
        undefined,
        undefined,
        undefined,
      );
    }
    this.logger.log(`Marked ${expired.length} prescriptions as expired`);
    return expired.length;
  }

  private generatePrescriptionNumber(): string {
    const now = new Date();
    const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
    const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `RX-${datePart}-${randomPart}`;
  }

  // ─── PDF Generation ────────────────────────────────────────

  async generatePdf(
    id: string,
    clinicInfo?: {
      name: string;
      specialty?: string;
      address?: string;
      phone?: string;
    },
    doctorInfo?: { fullName: string; specialty: string },
  ): Promise<Buffer> {
    const prescription = await this.prescriptionRepository.findOne(id);

    // Resolve psychotropic flag for PDF header
    let hasPsychotropic = false;
    for (const item of prescription.items || []) {
      if (item.medicationId) {
        try {
          const med = await this.medicationCatalogService.findOne(
            item.medicationId,
          );
          if (med.isPsychotropic) {
            hasPsychotropic = true;
            break;
          }
        } catch {
          // not found — skip
        }
      }
    }

    const clinic = clinicInfo ?? {
      name: prescription.clinic?.name ?? 'Cabinet Médical',
      specialty: '',
      address: '',
      phone: '',
    };

    const doctor = doctorInfo ?? {
      fullName: prescription.doctor?.user
        ? `${prescription.doctor.user.lastName} ${prescription.doctor.user.firstName}`
        : 'Dr.',
      specialty: prescription.doctor?.specialization ?? '',
    };

    return this.pdfService.generatePdf(
      prescription,
      clinic,
      doctor,
      hasPsychotropic,
    );
  }
}
