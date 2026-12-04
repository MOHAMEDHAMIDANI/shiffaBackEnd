import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { fromEvent, Observable } from 'rxjs';
import { map, filter } from 'rxjs/operators';
import { MessageEvent } from '@nestjs/common';
import { InpatientAdmissionEntity } from './entity/inpatient_admission.entity';
import {
  AdmitPatientDto,
  UpdateInpatientDto,
  AddDailyNoteDto,
  TransferBedDto,
} from './dto/inpatient.dto';
import {
  bed_status,
  inpatient_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { HospitalService } from 'src/hospital/hospital.service';
import { BedAssignmentEntity } from 'src/hospital/entity/bed_assignment.entity';
import { DepartmentEntity } from 'src/hospital/entity/department.entity';

@Injectable()
export class InpatientService {
  constructor(
    @InjectRepository(InpatientAdmissionEntity)
    private readonly admissionRepo: Repository<InpatientAdmissionEntity>,
    private readonly eventEmitter: EventEmitter2,
    @Inject(forwardRef(() => HospitalService))
    private readonly hospital: HospitalService,
  ) {}

  async admit(
    clinicId: string,
    userId: string,
    dto: AdmitPatientDto,
  ): Promise<InpatientAdmissionEntity> {
    const finalClinicId = clinicId || dto.clinicId;
    // Quick admit of a new patient: check the bed first (fail before creating anyone), then
    // create the record exactly like patient management does, then admit.
    if (!dto.patientId && dto.newPatient) {
      if (dto.bedId) await this.hospital.assertBedFree(dto.bedId);
      const patient = await this.hospital.createPatientForAdmission(
        { ...dto.newPatient, clinicId: finalClinicId } as any,
        userId,
      );
      dto = { ...dto, patientId: patient.id };
      delete (dto as any).newPatient;
    }
    if (!dto.patientId) {
      throw new BadRequestException({ code: 'PATIENT_REQUIRED', message: 'Choose a patient or fill in the new patient' });
    }
    delete (dto as any).newPatient;
    const build = (extra: Partial<InpatientAdmissionEntity> = {}) =>
      this.admissionRepo.create({
        ...dto,
        clinicId: finalClinicId,
        createdById: userId,
        updatedById: userId,
        admissionDate: new Date(dto.admissionDate),
        status: inpatient_status.ADMITTED,
        auditTrail: [{ action: 'ADMITTED', by: userId, at: new Date() }],
        ...extra,
      });

    let saved: InpatientAdmissionEntity;
    if (dto.bedId) {
      const bedId = dto.bedId;
      // Admission + bed in one transaction: both exist, or neither.
      saved = await this.admissionRepo.manager.transaction(async (m) => {
        const loc = await this.hospital.bedLocation(m, bedId);
        await this.assertSameFacility(m, loc.clinicId, finalClinicId);
        if (dto.serviceId) await this.assertService(m, dto.serviceId, loc.clinicId);
        const admission = await m.getRepository(InpatientAdmissionEntity).save(
          build({
            bedId,
            serviceId: dto.serviceId ?? loc.serviceId,
            roomNumber: loc.roomNumber,
            bedNumber: loc.bedNumber,
          }),
        );
        await this.hospital.occupyBed(m, {
          bedId,
          patientId: dto.patientId,
          admissionId: admission.id,
          reason: dto.reason ?? null,
          assignedById: userId,
        });
        return admission;
      });
      this.hospital.emitBed('inpatient.bed.assigned', bedId, bed_status.OCCUPIED, {
        patientId: saved.patientId,
        clinicId: finalClinicId,
      });
    } else {
      if (dto.serviceId) await this.assertService(this.admissionRepo.manager, dto.serviceId, null);
      saved = await this.admissionRepo.save(build());
    }

    const payload = {
      eventName: 'inpatient.admission.confirmed',
      admissionId: saved.id,
      patientId: saved.patientId,
      clinicId: finalClinicId,
      channels: [NotificationChannel.IN_APP],
      context: {
        roomNumber: saved.roomNumber,
        bedNumber: saved.bedNumber,
      },
    };
    this.eventEmitter.emit('inpatient.admission.confirmed', payload);
    return saved;
  }

  /** Move an admitted patient to another bed (the old bed goes to cleaning). */
  async transfer(
    clinicId: string,
    id: string,
    userId: string,
    dto: TransferBedDto,
  ): Promise<InpatientAdmissionEntity> {
    const result = await this.admissionRepo.manager.transaction(async (m) => {
      const repo = m.getRepository(InpatientAdmissionEntity);
      const admission = await repo.findOne({ where: { id, clinicId } });
      if (!admission) throw new NotFoundException('Admission not found');
      if (admission.status === inpatient_status.DISCHARGED) {
        throw new BadRequestException({
          code: 'ADMISSION_DISCHARGED',
          message: 'This stay is already discharged',
        });
      }
      if (admission.bedId === dto.bedId) {
        throw new BadRequestException({
          code: 'SAME_BED',
          message: 'The patient is already in this bed',
        });
      }
      const loc = await this.hospital.bedLocation(m, dto.bedId);
      await this.assertSameFacility(m, loc.clinicId, clinicId);
      if (dto.serviceId) await this.assertService(m, dto.serviceId, loc.clinicId);

      const open = await this.openAssignment(m, admission);
      const released = open ? await this.hospital.releaseBed(m, open) : null;
      await this.hospital.occupyBed(m, {
        bedId: dto.bedId,
        patientId: admission.patientId,
        admissionId: admission.id,
        reason: dto.reason ?? null,
        assignedById: userId,
      });

      const fromBed = admission.bedId;
      admission.bedId = dto.bedId;
      admission.roomNumber = loc.roomNumber;
      admission.bedNumber = loc.bedNumber;
      admission.serviceId = dto.serviceId ?? admission.serviceId ?? loc.serviceId;
      admission.updatedById = userId;
      admission.auditTrail = [
        ...(admission.auditTrail || []),
        {
          action: 'BED_TRANSFER',
          by: userId,
          at: new Date(),
          fromBed,
          toBed: dto.bedId,
          reason: dto.reason,
        },
      ];
      return { admission: await repo.save(admission), released };
    });

    if (result.released) {
      await this.hospital.cancelBedTasks(result.released.id);
      this.hospital.emitBed('inpatient.bed.discharged', result.released.bedId, bed_status.CLEANING, {
        clinicId,
      });
    }
    this.hospital.emitBed('inpatient.bed.assigned', dto.bedId, bed_status.OCCUPIED, {
      patientId: result.admission.patientId,
      clinicId,
    });
    return result.admission;
  }

  async findAll(clinicId: string, patientId?: string, doctorId?: string) {
    const qb = this.admissionRepo
      .createQueryBuilder('a')
      .leftJoin('doctor', 'dr', 'dr.id = a.doctor_id')
      .leftJoin('user', 'u', 'u.id = dr.user_id')
      .leftJoin('clinic_branch', 'br', 'br.id = a.branch_id')
      .leftJoin('department', 'svc', 'svc.id = a.service_id');

    // SCOPING LOGIC: Prioritize Branch/Doctor filtering for history
    if (patientId) {
      qb.where('a.patientId = :patientId', { patientId });

      if (doctorId && doctorId !== 'undefined') {
        // Doctor's View: All admissions for this patient by this doctor
        qb.andWhere('a.doctorId = :doctorId', { doctorId });
      } else if (clinicId) {
        // Since many records store branchId where clinicId is expected
        qb.andWhere('(a.clinicId = :clinicId OR a.branchId = :clinicId)', {
          clinicId,
        });
      }
    } else {
      // General list (not patient history)
      qb.where('(a.clinicId = :clinicId OR a.branchId = :clinicId)', {
        clinicId,
      });
      if (doctorId && doctorId !== 'undefined') {
        qb.andWhere('a.doctorId = :doctorId', { doctorId });
      }
    }

    const raw = await qb
      .select([
        'a.id AS a_id',
        'a.patientId AS a_patient_id',
        'a.doctorId AS a_doctor_id',
        'a.branchId AS a_branch_id',
        'a.clinicId AS a_clinic_id',
        'a.roomNumber AS a_room_number',
        'a.bedNumber AS a_bed_number',
        'a.bedId AS a_bed_id',
        'a.serviceId AS a_service_id',
        'svc.name AS svc_name',
        'a.admissionDate AS a_admission_date',
        'a.dischargeDate AS a_discharge_date',
        'a.treatmentPlan AS a_treatment_plan',
        'a.status AS a_status',
        'a.createdAt AS a_created_at',
        'a.updatedAt AS a_updated_at',
        'dr.id AS dr_id',
        'u.firstName AS u_firstname',
        'u.lastName AS u_lastname',
        'br.id AS br_id',
        'br.address AS br_address',
        'br.wilaya AS br_wilaya',
        'br.commune AS br_commune',
      ])
      .orderBy('a.createdAt', 'DESC')
      .getRawMany();

    return raw.map((r) => ({
      id: r.a_id,
      patientId: r.a_patient_id,
      doctorId: r.a_doctor_id,
      branchId: r.a_branch_id,
      clinicId: r.a_clinic_id,
      roomNumber: r.a_room_number,
      bedNumber: r.a_bed_number,
      bedId: r.a_bed_id,
      serviceId: r.a_service_id,
      serviceName: r.svc_name,
      admissionDate: r.a_admission_date,
      dischargeDate: r.a_discharge_date,
      treatmentPlan: r.a_treatment_plan,
      status: r.a_status,
      createdAt: r.a_created_at,
      updatedAt: r.a_updated_at,
      doctor: r.dr_id
        ? {
            id: r.dr_id,
            user: {
              firstName: r.u_firstname,
              lastName: r.u_lastname,
            },
          }
        : null,
      branch: r.br_id
        ? {
            id: r.br_id,
            address: r.br_address,
            wilaya: r.br_wilaya,
            commune: r.br_commune,
          }
        : null,
    }));
  }

  async findOne(
    clinicId: string,
    id: string,
  ): Promise<InpatientAdmissionEntity> {
    const admission = await this.admissionRepo.findOne({
      where: { id, clinicId },
    });
    if (!admission) throw new NotFoundException('Admission not found');
    return admission;
  }

  async update(
    clinicId: string,
    id: string,
    userId: string,
    dto: UpdateInpatientDto,
  ): Promise<InpatientAdmissionEntity> {
    const admission = await this.findOne(clinicId, id);
    // Beds move only through transfer / discharge, which keep the bed map in sync.
    delete dto.bedId;
    delete dto.roomNumber;
    delete dto.bedNumber;
    if (dto.status === inpatient_status.DISCHARGED) {
      throw new BadRequestException({
        code: 'USE_DISCHARGE',
        message: 'Use the discharge action to discharge a patient',
      });
    }
    if (dto.serviceId) {
      await this.assertService(this.admissionRepo.manager, dto.serviceId, null);
    }
    const auditEntry = {
      action: 'UPDATED',
      by: userId,
      at: new Date(),
      changes: Object.keys(dto),
    };
    Object.assign(admission, dto, {
      updatedById: userId,
      dischargeDate: dto.dischargeDate
        ? new Date(dto.dischargeDate)
        : admission.dischargeDate,
      auditTrail: [...(admission.auditTrail || []), auditEntry],
    });
    return this.admissionRepo.save(admission);
  }

  async addDailyNote(
    clinicId: string,
    id: string,
    userId: string,
    dto: AddDailyNoteDto,
  ): Promise<InpatientAdmissionEntity> {
    const admission = await this.findOne(clinicId, id);
    const noteEntry = {
      date: new Date(),
      authorId: userId,
      note: dto.note,
      vitals: dto.vitals,
    };
    admission.dailyNotes = [...(admission.dailyNotes || []), noteEntry];
    admission.updatedById = userId;
    return this.admissionRepo.save(admission);
  }

  async discharge(
    clinicId: string,
    id: string,
    userId: string,
    summary?: string,
  ): Promise<InpatientAdmissionEntity> {
    const { saved, released } = await this.admissionRepo.manager.transaction(async (m) => {
      const repo = m.getRepository(InpatientAdmissionEntity);
      const admission = await repo.findOne({ where: { id, clinicId } });
      if (!admission) throw new NotFoundException('Admission not found');
      if (admission.status === inpatient_status.DISCHARGED) {
        throw new BadRequestException({
          code: 'ADMISSION_DISCHARGED',
          message: 'This stay is already discharged',
        });
      }
      admission.status = inpatient_status.DISCHARGED;
      admission.dischargedById = userId;
      admission.dischargeDate = new Date();
      if (summary) admission.dischargeSummary = summary;
      admission.auditTrail = [
        ...(admission.auditTrail || []),
        { action: 'DISCHARGED', by: userId, at: new Date() },
      ];
      admission.updatedById = userId;
      // Free the bed in the same transaction.
      const open = await this.openAssignment(m, admission);
      const released = open ? await this.hospital.releaseBed(m, open) : null;
      return { saved: await repo.save(admission), released };
    });

    if (released) {
      await this.hospital.cancelBedTasks(released.id);
      this.hospital.emitBed('inpatient.bed.discharged', released.bedId, bed_status.CLEANING, {
        clinicId,
      });
    }

    const payload = {
      eventName: 'inpatient.discharge.ready',
      admissionId: saved.id,
      patientId: saved.patientId,
      clinicId,
      channels: [NotificationChannel.IN_APP],
      context: {
        roomNumber: saved.roomNumber,
      },
    };
    this.eventEmitter.emit('inpatient.discharge.ready', payload);
    return saved;
  }

  getLiveEvents(clinicId: string, branchId?: string): Observable<MessageEvent> {
    return fromEvent(this.eventEmitter, 'inpatient.*').pipe(
      filter((payload: any) => {
        if (payload.clinicId !== clinicId) return false;
        if (branchId && payload.branchId && payload.branchId !== branchId)
          return false;
        return true;
      }),
      map(
        (payload: any) =>
          ({
            data: {
              type: payload.eventName.split('.').pop().toUpperCase(),
              bedId: payload.bedId,
              patientName: payload.patientName,
              roomId: payload.roomId,
              status: payload.status,
              taskId: payload.taskId,
              title: payload.title,
              priority: payload.priority,
              timestamp: new Date().toISOString(),
            },
          }) as MessageEvent,
      ),
    );
  }

  // ─── Helpers ─────────────────────────────────────────────

  /** The open bed assignment of a stay (by link, or by the stay's bed for older rows). */
  private async openAssignment(m: EntityManager, admission: InpatientAdmissionEntity) {
    const repo = m.getRepository(BedAssignmentEntity);
    const byLink = await repo.findOne({
      where: { admissionId: admission.id, dischargeDate: IsNull() },
    });
    if (byLink || !admission.bedId) return byLink;
    return repo.findOne({
      where: {
        bedId: admission.bedId,
        patientId: admission.patientId,
        dischargeDate: IsNull(),
      },
    });
  }

  /** The bed must belong to the user's facility (the clinic or one of its branches). */
  private async assertSameFacility(m: EntityManager, bedClinicId: string, contextId: string) {
    if (bedClinicId === contextId) return;
    const [row] = await m.query(
      `SELECT 1 FROM clinic_branch WHERE id = $1 AND clinic_id = $2`,
      [contextId, bedClinicId],
    );
    if (!row) {
      throw new BadRequestException({
        code: 'BED_OTHER_FACILITY',
        message: 'This bed belongs to another facility',
      });
    }
  }

  private async assertService(m: EntityManager, serviceId: string, clinicId: string | null) {
    const service = await m.getRepository(DepartmentEntity).findOne({ where: { id: serviceId } });
    if (!service || !service.isActive || (clinicId && service.clinicId !== clinicId)) {
      throw new BadRequestException({
        code: 'SERVICE_NOT_FOUND',
        message: 'Unknown service for this hospital',
      });
    }
  }
}
