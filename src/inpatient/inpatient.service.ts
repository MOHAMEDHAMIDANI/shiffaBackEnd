import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { fromEvent, Observable } from 'rxjs';
import { map, filter } from 'rxjs/operators';
import { MessageEvent } from '@nestjs/common';
import { InpatientAdmissionEntity } from './entity/inpatient_admission.entity';
import {
  AdmitPatientDto,
  UpdateInpatientDto,
  AddDailyNoteDto,
} from './dto/inpatient.dto';
import {
  inpatient_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';

@Injectable()
export class InpatientService {
  constructor(
    @InjectRepository(InpatientAdmissionEntity)
    private readonly admissionRepo: Repository<InpatientAdmissionEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async admit(
    clinicId: string,
    userId: string,
    dto: AdmitPatientDto,
  ): Promise<InpatientAdmissionEntity> {
    const finalClinicId = clinicId || (dto as any).clinicId;
    const admission = this.admissionRepo.create({
      ...dto,
      clinicId: finalClinicId,
      createdById: userId,
      updatedById: userId,
      admissionDate: new Date(dto.admissionDate),
      status: inpatient_status.ADMITTED,
      auditTrail: [{ action: 'ADMITTED', by: userId, at: new Date() }],
    });
    const saved = await this.admissionRepo.save(admission);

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

  async findAll(clinicId: string, patientId?: string, doctorId?: string) {
    const qb = this.admissionRepo
      .createQueryBuilder('a')
      .leftJoin('doctor', 'dr', 'dr.id = a.doctor_id')
      .leftJoin('user', 'u', 'u.id = dr.user_id')
      .leftJoin('clinic_branch', 'br', 'br.id = a.branch_id');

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
    const admission = await this.findOne(clinicId, id);
    admission.status = inpatient_status.DISCHARGED;
    admission.dischargedById = userId;
    admission.dischargeDate = new Date();
    if (summary) admission.dischargeSummary = summary;
    admission.auditTrail = [
      ...(admission.auditTrail || []),
      { action: 'DISCHARGED', by: userId, at: new Date() },
    ];
    admission.updatedById = userId;
    const saved = await this.admissionRepo.save(admission);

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
              timestamp: new Date().toISOString(),
            },
          }) as MessageEvent,
      ),
    );
  }
}
