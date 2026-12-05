import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  BadRequestException,
  ForbiddenException,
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
import { CreatePrescriptionItemDto } from 'src/prescription_item/dto/create-prescription_item.dto';
import { PrescriptionEntity } from './entity/prescription.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import {
  prescription_status,
  dispensing_status,
  NotificationChannel,
  clinic_member_source,
  queue_ticket_status,
} from 'src/common/enum/all.enum';
import { isPrescriptionDispensable } from './prescription-status.util';
import { ClinicMemberService } from 'src/clinic_member/clinic_member.service';
import { QueueRepository } from 'src/clinic_queue/clinic_queue.repository';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { UpdatePrescriptionPrintConfigDto } from 'src/prescription_print_config/dto/update-print-config.dto';
import { PrescriptionSigningService } from './services/prescription-signing.service';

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
    private readonly queueRepository: QueueRepository,
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly signingService: PrescriptionSigningService,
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
    patientId?: string,
  ): Promise<SafetyWarning[]> {
    const warnings: SafetyWarning[] = [];

    // Resolve patient age if patientId exists
    let patientAge: number | null = null;
    if (patientId) {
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
    }

    for (const item of items) {
      if (!item.medicationId) continue;

      try {
        const med = await this.medicationCatalogService.findOne(
          item.medicationId,
        );

        // Validation logic for nomenclature-based medications goes here
        // Currently, psychotropic/age/pregnancy checks are not enforced from catalog fields
      } catch (e) {
        if (e instanceof BadRequestException) throw e;
        // Medication not found in catalog — skip guard
      }
    }

    return warnings;
  }

  /**
   * Hospital service a new prescription belongs to: the service queue of its
   * ticket, else the doctor's only active service in that hospital. Null in
   * clinics or when the doctor works in several services.
   */
  private async resolveServiceId(data: {
    doctorId?: string;
    clinicId?: string;
    queueTicketId?: string;
  }): Promise<string | null> {
    if (data.queueTicketId) {
      const [row] = await this.dataSource.query(
        `SELECT s.service_id AS id FROM queue_ticket t JOIN queue_session s ON s.id = t.queue_session_id
          WHERE t.id = $1 AND s.service_id IS NOT NULL`,
        [data.queueTicketId],
      );
      if (row?.id) return row.id;
    }
    if (!data.doctorId || !data.clinicId) return null;
    const rows = await this.dataSource.query(
      `SELECT DISTINCT m.service_id AS id
         FROM service_member m JOIN department d ON d.id = m.service_id
        WHERE m.doctor_id = $1 AND m.is_active AND d."isActive"
          AND d.clinic_id = COALESCE((SELECT clinic_id FROM clinic_branch WHERE id = $2), $2::uuid)`,
      [data.doctorId, data.clinicId],
    );
    return rows.length === 1 ? rows[0].id : null;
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

    // Sanitize user/patient IDs
    if (!prescriptionData.userId || prescriptionData.userId.trim() === '') {
      prescriptionData.userId = null;
    }
    if (
      !prescriptionData.patientId ||
      prescriptionData.patientId.trim() === ''
    ) {
      prescriptionData.patientId = null;
    }

    const serviceId = await this.resolveServiceId(prescriptionData as any).catch(() => null);

    const prescription = await this.prescriptionRepository.create({
      ...prescriptionData,
      ...(serviceId ? { serviceId } : {}),
      createdById: audit?.performedBy ?? dto.doctorId,
    } as any);

    if (items && items.length > 0) {
      await this.prescriptionItemService.createItems(prescription.id, items);
    }

    try {
      if (prescription.userId || dto.userId) {
        await this.clinicMemberService.ensureMember({
          clinicId: prescription.clinicId,
          userId: prescription.userId ?? dto.userId,
          sourceType: clinic_member_source.PRESCRIPTION,
          sourceId: prescription.id,
        });
      }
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

    const full = await this.prescriptionRepository.findOne(prescription.id);

    // Notify the patient. Event names must have exactly 2 segments to match
    // the notification listener's `prescription.*` wildcard.
    if (dto.userId) {
      this.eventEmitter.emit('prescription.created', {
        eventName: 'prescription.created',
        prescriptionId: prescription.id,
        patientId: dto.userId,
        channels: [NotificationChannel.IN_APP],
        context: {
          doctorName: await this.getDoctorDisplayName(dto.doctorId),
          medicationNames: items?.map((i) => i.medicationName) || [],
        },
        data: { prescriptionId: prescription.id, doctorId: dto.doctorId },
      });
    }

    return { prescription: full, warnings };
  }

  // ─── Create from Template ─────────────────────────────────

  async createFromTemplate(
    templateId: string,
    userId: string,
    doctorId: string,
    clinicId: string,
    branchId?: string,
    appointmentId?: string,
    audit?: AuditContext,
  ) {
    const template = await this.templateService.findOne(templateId);

    const dto: CreatePrescriptionDto = {
      userId,
      doctorId,
      clinicId,
      branchId,
      appointmentId,
      prescriptionDate: new Date().toISOString().split('T')[0],
      prescriptionType: template.prescriptionType,
      diagnosis: template.diagnosis,
      notes: template.notes,
      isRenewable: template.isRenewable,
      numberOfRenewals: template.numberOfRenewals,
      validityPeriodDays: template.validityPeriodDays,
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

  // ─── Quick Clone (chronic renewal) ────────────────────────

  async clonePrescription(
    id: string,
    audit?: AuditContext,
  ): Promise<{ prescription: PrescriptionEntity; warnings: SafetyWarning[] }> {
    const source = await this.prescriptionRepository.findOne(id);

    const dto: CreatePrescriptionDto = {
      userId: source.userId,
      doctorId: source.doctorId,
      clinicId: source.clinicId,
      branchId: source.branchId,
      prescriptionDate: new Date().toISOString().split('T')[0],
      prescriptionType: source.prescriptionType,
      diagnosis: source.diagnosis,
      notes: source.notes,
      allergies: source.allergies,
      refillsAllowed: source.refillsAllowed,
      isRenewable: source.isRenewable,
      numberOfRenewals: source.numberOfRenewals,
      validityPeriodDays: source.validityPeriodDays,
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

  // ─── Draft Creation (from Queue Ticket) ────────────────────

  async createDraftFromTicket(
    ticketId: string,
    audit?: AuditContext,
  ): Promise<PrescriptionEntity> {
    // Idempotent: return existing prescription if one exists for this ticket
    const existing = await this.prescriptionRepository.findByTicket(ticketId);
    if (existing) return existing;

    const ticket = await this.queueRepository.getTicket(ticketId);
    if (!ticket) {
      throw new NotFoundException('Queue ticket not found');
    }
    if (ticket.status !== queue_ticket_status.IN_PROGRESS) {
      throw new BadRequestException(
        'Can only create prescriptions for IN_PROGRESS tickets',
      );
    }

    const session = await this.queueRepository.getSession(
      ticket.queueSessionId,
    );

    const patientUserId = ticket.userId ?? ticket.patient?.userId;

    const prescription = await this.prescriptionRepository.create({
      userId: patientUserId,
      doctorId: session.doctorId,
      clinicId: session.clinicId,
      branchId: session.branchId, // Set branchId
      queueTicketId: ticketId,
      prescriptionNumber: this.generatePrescriptionNumber(),
      prescriptionDate: new Date(),
      status: prescription_status.DRAFT,
      createdById: audit?.performedBy ?? session.doctorId,
    } as Partial<PrescriptionEntity>);

    await this.prescriptionHistoryService.logAction(
      prescription.id,
      'CREATED',
      audit?.performedBy ?? session.doctorId,
      'DOCTOR',
      {
        prescriptionNumber: prescription.prescriptionNumber,
        source: 'queue_ticket',
      },
      undefined,
      audit?.ipAddress,
      audit?.userAgent,
    );

    return this.prescriptionRepository.findOne(prescription.id);
  }

  // ─── Draft Creation (from Appointment) ─────────────────────

  async createDraftFromAppointment(
    appointmentId: string,
    audit?: AuditContext,
  ): Promise<PrescriptionEntity> {
    // Idempotent: return existing prescription if one exists for this appointment
    const existing =
      await this.prescriptionRepository.findByAppointment(appointmentId);
    if (existing) return existing;

    // Resolve appointment via the relation on the repository
    const appointmentRepo = this.dataSource.getRepository('AppointmentEntity');
    const appointment = await appointmentRepo.findOne({
      where: { id: appointmentId },
    });
    if (!appointment) {
      throw new NotFoundException('Appointment not found');
    }

    // Récupérer slot et branche si possible
    let slot = null;
    let branch = null;
    if (appointment.slotId) {
      const slotRepo = this.dataSource.getRepository('AppointmentSlotEntity');
      slot = await slotRepo.findOne({ where: { id: appointment.slotId } });
      if (slot && slot.branchId) {
        const branchRepo = this.dataSource.getRepository('ClinicBranchEntity');
        branch = await branchRepo.findOne({ where: { id: slot.branchId } });
      }
    }

    const prescription = await this.prescriptionRepository.create({
      userId: appointment.userId,
      doctorId: appointment.doctorId,
      clinicId: appointment.clinicId,
      branchId: branch?.id ?? null, // Set branchId
      appointmentId,
      prescriptionNumber: this.generatePrescriptionNumber(),
      prescriptionDate: new Date(),
      status: prescription_status.DRAFT,
      createdById: audit?.performedBy ?? appointment.doctorId,
      // Champs patient/branche même sans userId
      dateNaissance: appointment.dateNaissance ?? null,
      adresseBranche: branch?.address ?? null,
      numeroBranche: branch?.id ?? null,
      faitA: branch?.wilaya ?? branch?.commune ?? branch?.address ?? null,
    } as Partial<PrescriptionEntity>);

    await this.prescriptionHistoryService.logAction(
      prescription.id,
      'CREATED',
      audit?.performedBy ?? appointment.doctorId,
      'DOCTOR',
      {
        prescriptionNumber: prescription.prescriptionNumber,
        source: 'appointment',
      },
      undefined,
      audit?.ipAddress,
      audit?.userAgent,
    );

    return this.prescriptionRepository.findOne(prescription.id);
  }

  // ─── Finalize Draft ────────────────────────────────────────

  async finalizePrescription(
    id: string,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (prescription.status !== prescription_status.DRAFT) {
      throw new BadRequestException('Can only finalize DRAFT prescriptions');
    }

    prescription.status = prescription_status.FINALIZED;
    prescription.prescriptionDate = new Date();
    await this.prescriptionRepository.save(prescription);

    // Digital signing is no longer automatic: the doctor signs explicitly
    // via PATCH /prescription/:id/sign (see signPrescription below).

    await this.prescriptionHistoryService.logAction(
      id,
      'FINALIZED',
      audit.performedBy,
      'DOCTOR',
      { prescriptionNumber: prescription.prescriptionNumber },
      undefined,
      audit.ipAddress,
      audit.userAgent,
    );

    // Notify the patient (2-segment event name, see create()).
    if (prescription.userId) {
      this.eventEmitter.emit('prescription.finalized', {
        eventName: 'prescription.finalized',
        prescriptionId: prescription.id,
        patientId: prescription.userId,
        channels: [NotificationChannel.IN_APP],
        context: {
          doctorName: await this.getDoctorDisplayName(prescription.doctorId),
          medicationNames: prescription.items?.map((i) => i.medicationName) || [],
        },
        data: { prescriptionId: prescription.id, doctorId: prescription.doctorId },
      });
    }

    return this.prescriptionRepository.findOne(id);
  }

  // ─── Manual Digital Signature ──────────────────────────────

  async signPrescription(
    id: string,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    const signableStatuses = [
      prescription_status.FINALIZED,
      prescription_status.ACTIVE,
      prescription_status.REFILLED,
    ];
    if (!signableStatuses.includes(prescription.status)) {
      throw new BadRequestException(
        'Only finalized prescriptions can be signed',
      );
    }

    if (prescription.rxSignature) {
      throw new BadRequestException('Prescription is already signed');
    }

    const isIssuingDoctor =
      prescription.doctorId === audit.performedBy ||
      (prescription.doctor as any)?.userId === audit.performedBy;
    if (!isIssuingDoctor) {
      throw new ForbiddenException(
        'Only the issuing doctor can sign this prescription',
      );
    }

    await this.signingService.signPrescription(prescription);

    await this.prescriptionHistoryService.logAction(
      id,
      'SIGNED',
      audit.performedBy,
      'DOCTOR',
      { prescriptionNumber: prescription.prescriptionNumber },
      undefined,
      audit.ipAddress,
      audit.userAgent,
    );

    return this.prescriptionRepository.findOne(id);
  }

  // ─── Lookup by Ticket / Appointment (nullable) ─────────────

  async getPrescriptionByTicket(
    queueTicketId: string,
  ): Promise<PrescriptionEntity | null> {
    return this.prescriptionRepository.findByTicket(queueTicketId);
  }

  // ─── Add Item with Medication Warnings ─────────────────────

  async addItemWithWarnings(
    prescriptionId: string,
    dto: CreatePrescriptionItemDto,
  ): Promise<{ item: PrescriptionItemEntity; warnings: string[] }> {
    const prescription =
      await this.prescriptionRepository.findOne(prescriptionId);

    const warnings: string[] = [];

    if (dto.medicationId) {
      try {
        const med = await this.medicationCatalogService.findOne(
          dto.medicationId,
        );

        // Check patient allergies
        if (prescription.allergies) {
          const allergyLower = prescription.allergies.toLowerCase();
          const medNameLower = (med.nom_de_marque || '').toLowerCase();
          const genericLower = (med.dci || '').toLowerCase();
          if (
            (medNameLower && allergyLower.includes(medNameLower)) ||
            (genericLower && allergyLower.includes(genericLower))
          ) {
            warnings.push(
              `⚠ Allergie détectée: le patient a une allergie signalée à "${med.nom_de_marque}"`,
            );
          }
        }
      } catch {
        // Medication not found in catalog — skip warnings
      }
    }

    const item = await this.prescriptionItemService.addItem(
      prescriptionId,
      dto,
    );
    return { item, warnings };
  }

  // ─── Draft Cleanup ─────────────────────────────────────────

  async cleanupAbandonedDrafts(): Promise<number> {
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);

    const qb = this.dataSource
      .getRepository(PrescriptionEntity)
      .createQueryBuilder('p')
      .leftJoin('queue_ticket', 'qt', 'qt.id = p.queue_ticket_id')
      .leftJoin('appointment', 'a', 'a.id = p.appointment_id')
      .where('p.status = :status', { status: prescription_status.DRAFT })
      .andWhere('p."createdAt" <= :cutoff', { cutoff: thirtyMinutesAgo })
      .andWhere(
        '(' +
          "(p.queue_ticket_id IS NOT NULL AND qt.status IN ('COMPLETED', 'NO_SHOW', 'SKIPPED', 'CANCELLED'))" +
          ' OR ' +
          "(p.appointment_id IS NOT NULL AND a.status IN ('COMPLETED', 'CANCELLED'))" +
          ' OR ' +
          '(p.queue_ticket_id IS NULL AND p.appointment_id IS NULL)' +
          ')',
      );

    const drafts = await qb.getMany();

    for (const draft of drafts) {
      draft.status = prescription_status.CANCELLED;
      await this.prescriptionRepository.save(draft);

      await this.prescriptionHistoryService.logAction(
        draft.id,
        'CANCELLED',
        'SYSTEM',
        'SYSTEM',
        { reason: 'consultation_ended_without_finalizing' },
        'Auto-cancelled: consultation ended without finalizing',
        undefined,
        undefined,
      );
    }

    return drafts.length;
  }

  // ─── Read ──────────────────────────────────────────────────

  async getPrescription(id: string): Promise<PrescriptionEntity> {
    return this.prescriptionRepository.findOne(id);
  }

  async getPrescriptionsByPatient(
    patientOrUserId: string,
    filters?: FilterPrescriptionDto,
  ) {
    return this.prescriptionRepository.findByPatient(patientOrUserId, filters);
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
  ): Promise<PrescriptionEntity | null> {
    return this.prescriptionRepository.findByAppointment(appointmentId);
  }

  // ─── Update ────────────────────────────────────────────────

  async updatePrescription(
    id: string,
    dto: UpdatePrescriptionDto,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (
      prescription.status !== prescription_status.ACTIVE &&
      prescription.status !== prescription_status.DRAFT
    ) {
      throw new BadRequestException(
        'Can only update active or draft prescriptions',
      );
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
    if (!prescription) {
      throw new NotFoundException(`Prescription ${id} not found`);
    }

    // 1. Guard against cancelling or deleting an already dispensed prescription
    const isDispensed =
      prescription.status === prescription_status.FILLED ||
      prescription.status === prescription_status.PARTIALLY_FILLED ||
      prescription.dispensingStatus === dispensing_status.DISPENSED ||
      prescription.dispensingStatus === dispensing_status.PARTIALLY_DISPENSED ||
      Boolean(prescription.items?.some((i) => i.isDispensed));

    if (isDispensed) {
      throw new BadRequestException(
        'Cannot cancel or delete a prescription that has already been dispensed by a pharmacy',
      );
    }

    // 2. Draft prescriptions can be permanently removed (never officially issued)
    if (prescription.status === prescription_status.DRAFT) {
      await this.prescriptionRepository.remove(id);
      return prescription;
    }

    // 3. Finalized / Active prescriptions MUST NOT be deleted from the database!
    // Instead, they are revoked with full audit preservation for non-repudiation.
    if (
      prescription.status === prescription_status.REVOKED ||
      prescription.status === prescription_status.CANCELLED
    ) {
      throw new BadRequestException(
        'Prescription is already cancelled or revoked',
      );
    }

    prescription.status = prescription_status.REVOKED;
    prescription.rxSignature = null as any;
    await this.prescriptionRepository.save(prescription);
    // Pharmacy side: stop reminders, cancel open pharmacy requests (releases reserved stock)
    this.eventEmitter.emit('prescription.revoked', { prescriptionId: id, byUserId: audit.performedBy });

    await this.prescriptionHistoryService.logAction(
      id,
      'REVOKED',
      audit.performedBy,
      'DOCTOR',
      {
        reason: reason || 'Cancelled by doctor',
        prescriptionNumber: prescription.prescriptionNumber,
      },
      undefined,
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

  /**
   * @deprecated Deducts from the *prescriber's* clinic stock and has no partial
   * dispensing. Replaced by the pharmacy DispensingService (XpertPharm plan,
   * step 07); this method will become a backward-compatible wrapper.
   */
  async dispensePrescription(
    id: string,
    dispensedBy: string,
    audit: AuditContext,
  ): Promise<PrescriptionEntity> {
    const prescription = await this.prescriptionRepository.findOne(id);

    if (!isPrescriptionDispensable(prescription.status)) {
      throw new BadRequestException(
        'Can only dispense active, finalized, refilled or partially filled prescriptions',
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

          const dispensedQty = Number(item.quantity ?? 0);
          if (stockEntry && dispensedQty > 0) {
            await this.stockRepository.deductStock(stockEntry.id, dispensedQty);
          } else if (!stockEntry) {
            this.logger.warn(
              `No stock entry found for medication "${item.medicationName}" in clinic ${prescription.clinicId}. Skipping stock deduction.`,
            );
          }

          await queryRunner.manager.update(PrescriptionItemEntity, item.id, {
            isDispensed: true,
            dispensedQty: dispensedQty > 0 ? dispensedQty : 0,
            dispensedAt: new Date(),
          });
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
      prescription.dispensingStatus = dispensing_status.DISPENSED;
      await queryRunner.manager.update(PrescriptionEntity, id, {
        isDispensed: true,
        dispensedAt: prescription.dispensedAt,
        dispensedBy: dispensedBy,
        status: prescription_status.FILLED,
        dispensingStatus: dispensing_status.DISPENSED,
      });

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
      logoImageUrl?: string;
    },
    doctorInfo?: { fullName: string; specialty: string },
    configOverride?: UpdatePrescriptionPrintConfigDto,
  ): Promise<Buffer> {
    const prescription = await this.prescriptionRepository.findOne(id);
    if (!prescription) {
      throw new NotFoundException(`Prescription ${id} not found`);
    }

    // No auto-signing here: unsigned prescriptions render without the
    // verification QR code. Signing is an explicit doctor action.

    // Resolve psychotropic flag (Currently disabled as nomenclature lacks this field)
    const hasPsychotropic = false;

    // Try to resolve branch phone number
    let branchPhone = '';
    let branchLogo = undefined;
    let branchAddress = '';
    let branchId: string | undefined = undefined;
    if (prescription.appointment?.slot?.branchId) {
      branchId = prescription.appointment.slot.branchId;
    } else if (prescription.doctor?.primaryBranchId) {
      branchId = prescription.doctor.primaryBranchId;
    }
    if (branchId) {
      const branchRepo = this.dataSource.getRepository('ClinicBranchEntity');
      const branch = await branchRepo.findOne({ where: { id: branchId } });
      if (branch) {
        branchPhone = branch.phoneNumber || '';
        branchLogo = branch.logoImageUrl || undefined;
        branchAddress = branch.address || '';
      }
    }
    const clinic = clinicInfo ?? {
      name: prescription.clinic?.name ?? 'Cabinet Médical',
      specialty: '',
      address:
        branchAddress ||
        (prescription.clinic as any)?.city ||
        (prescription.clinic as any)?.address ||
        '',
      phone: branchPhone || (await facilityMainPhone(this.dataSource, prescription.clinicId)),
      logoImageUrl:
        branchLogo || prescription.clinic?.logoImageUrl || undefined,
    };

    const doctor = doctorInfo ?? {
      fullName: prescription.doctor?.user
        ? `${prescription.doctor.user.lastName} ${prescription.doctor.user.firstName}`
        : 'Dr.',
      specialty: specialtyPractitioner(prescription.doctor?.specialization),
      cnomNumber:
        (prescription.doctor as any)?.registrationNumber ||
        (prescription.doctor as any)?.cnom ||
        (prescription.doctor as any)?.orderNumber ||
        '',
    };

    // Load doctor's print config (falls back to system defaults if not set)
    // Unsaved settings from the editor's settings pane (live preview only —
    // nothing is persisted here).
    const printConfig =
      await this.printConfigService.findEffectiveConfigWithOverride(
        prescription.doctorId,
        configOverride,
      );

    return this.pdfService.generatePdf(
      prescription,
      clinic,
      doctor,
      hasPsychotropic,
      printConfig,
    );
  }

  private async getDoctorDisplayName(doctorId?: string): Promise<string> {
    if (!doctorId) return '';
    try {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { id: doctorId }, relations: ['user'] });
      return [doctor?.user?.firstName, doctor?.user?.lastName]
        .filter(Boolean)
        .join(' ');
    } catch {
      return '';
    }
  }
}
