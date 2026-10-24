import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { VisitEntity } from './entity/visit.entity';
import { VisitLetterEntity } from './entity/visit_letter.entity';
import {
  CreateVisitDto,
  CreateVisitLetterDto,
  UpdateVisitDto,
  VisitFilterDto,
} from './dto/visit.dto';
import { visit_status } from 'src/common/enum/all.enum';

import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { NoteEntity } from 'src/note/entity/note.entity';

@Injectable()
export class VisitService {
  constructor(
    @InjectRepository(VisitEntity)
    private readonly visitRepo: Repository<VisitEntity>,
    @InjectRepository(VisitLetterEntity)
    private readonly letterRepo: Repository<VisitLetterEntity>,
    @InjectRepository(MedicalDocumentEntity)
    private readonly medicalDocRepo: Repository<MedicalDocumentEntity>,
    @InjectRepository(NoteEntity)
    private readonly noteRepo: Repository<NoteEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async create(
    clinicId: string,
    userId: string,
    dto: CreateVisitDto,
  ): Promise<VisitEntity> {
    const finalClinicId = clinicId || dto.clinicId;
    const visit = this.visitRepo.create({
      ...dto,
      clinicId: finalClinicId,
      createdById: userId,
      updatedById: userId,
      status: dto.status || visit_status.DRAFT,
    });
    const saved = await this.visitRepo.save(visit);
    this.eventEmitter.emit('visit.created', { visit: saved, clinicId });
    return saved;
  }

  async findAll(clinicId: string, filter: VisitFilterDto) {
    const {
      patientId,
      doctorId,
      branchId,
      status,
      visitType,
      page = 1,
      limit = 20,
    } = filter;
    const qb = this.visitRepo
      .createQueryBuilder('v')
      .leftJoin('doctor', 'dr', 'dr.id = v.doctor_id')
      .leftJoin('user', 'u', 'u.id = dr.user_id')
      .leftJoin('clinic_branch', 'br', 'br.id = v.branch_id');

    // SCOPING LOGIC: Prioritize Branch/Doctor filtering for history
    if (patientId) {
      qb.where('v.patientId = :patientId', { patientId });

      if (doctorId && doctorId !== 'undefined') {
        // Doctor's View: All visits for this patient by this doctor
        qb.andWhere('v.doctorId = :doctorId', { doctorId });
      } else if (branchId && branchId !== 'undefined') {
        // Clinic's View: All visits for this patient at this branch
        qb.andWhere('v.branchId = :branchId', { branchId });
      } else {
        // Fallback to clinic scope if no branch/doctor context
        qb.andWhere('v.clinicId = :clinicId', { clinicId });
      }
    } else {
      // General list (not patient history)
      qb.where('v.clinicId = :clinicId', { clinicId });
      if (branchId) qb.andWhere('v.branchId = :branchId', { branchId });
      if (doctorId && doctorId !== 'undefined')
        qb.andWhere('v.doctorId = :doctorId', { doctorId });
    }

    if (status) qb.andWhere('v.status = :status', { status });
    if (visitType) qb.andWhere('v.visitType = :visitType', { visitType });

    qb.select([
      'v.id AS v_id',
      'v.patientId AS v_patient_id',
      'v.doctorId AS v_doctor_id',
      'v.branchId AS v_branch_id',
      'v.clinicId AS v_clinic_id',
      'v.visitDate AS v_visit_date',
      'v.visitType AS v_visit_type',
      'v.chiefComplaint AS v_chief_complaint',
      'v.vitals AS v_vitals',
      'v.notes AS v_notes',
      'v.diagnosis AS v_diagnosis',
      'v.medications AS v_medications',
      'v.procedures AS v_procedures',
      'v.referrals AS v_referrals',
      'v.attachmentUrls AS v_attachment_urls',
      'v.followUpDate AS v_follow_up_date',
      'v.status AS v_status',
      'v.durationMinutes AS v_duration_minutes',
      'v.appointmentId AS v_appointment_id',
      'v.createdAt AS v_created_at',
      'v.updatedAt AS v_updated_at',
      'dr.id AS dr_id',
      'u.firstName AS u_firstname',
      'u.lastName AS u_lastname',
      'br.id AS br_id',
      'br.address AS br_address',
      'br.wilaya AS br_wilaya',
      'br.commune AS br_commune',
    ])
      .orderBy('v.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const total = await qb.getCount();
    const raw = await qb.getRawMany();

    return {
      data: raw.map((r) => ({
        id: r.v_id,
        patientId: r.v_patient_id,
        doctorId: r.v_doctor_id,
        branchId: r.v_branch_id,
        clinicId: r.v_clinic_id,
        visitDate: r.v_visit_date,
        visitType: r.v_visit_type,
        chiefComplaint: r.v_chief_complaint,
        vitals: r.v_vitals,
        notes: r.v_notes,
        diagnosis: r.v_diagnosis,
        medications: r.v_medications,
        procedures: r.v_procedures,
        referrals: r.v_referrals,
        attachmentUrls: r.v_attachment_urls,
        followUpDate: r.v_follow_up_date,
        status: r.v_status,
        durationMinutes: r.v_duration_minutes,
        appointmentId: r.v_appointment_id,
        createdAt: r.v_created_at,
        updatedAt: r.v_updated_at,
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
      })),
      total,
      page,
      limit,
    };
  }

  async findOne(clinicId: string, id: string): Promise<VisitEntity> {
    const where: any = { id };
    if (clinicId) {
      where.clinicId = clinicId;
    }
    const visit = await this.visitRepo.findOne({
      where,
      relations: ['patient', 'doctor', 'doctor.user', 'clinic', 'branch'],
    });
    if (!visit) throw new NotFoundException('Visit not found');
    return visit;
  }

  async update(
    clinicId: string,
    id: string,
    userId: string,
    dto: UpdateVisitDto,
  ): Promise<VisitEntity> {
    const visit = await this.findOne(clinicId, id);
    if (visit.status === visit_status.CANCELLED) {
      throw new ForbiddenException('Cannot update a cancelled visit');
    }
    Object.assign(visit, dto, { updatedById: userId });
    const saved = await this.visitRepo.save(visit);

    // When visit is completed, emit event for billing auto-draft
    if (dto.status === visit_status.COMPLETED) {
      this.eventEmitter.emit('visit.completed', { visit: saved, clinicId });
    }
    return saved;
  }

  async remove(clinicId: string, id: string): Promise<void> {
    const visit = await this.findOne(clinicId, id);
    await this.visitRepo.softRemove(visit);
  }

  async getVisitsByPatient(clinicId: string, patientId: string) {
    return this.visitRepo.find({
      where: { clinicId, patientId },
      order: { createdAt: 'DESC' },
    });
  }

  async getAverageConsultationDuration(
    clinicId: string,
    doctorId?: string,
    branchId?: string,
  ): Promise<number> {
    const query = this.visitRepo
      .createQueryBuilder('v')
      .select('AVG(v.durationMinutes)', 'avgDuration')
      .where('v.clinicId = :clinicId', { clinicId })
      .andWhere('v.status = :status', { status: visit_status.COMPLETED })
      .andWhere('v.durationMinutes IS NOT NULL')
      .andWhere('v.durationMinutes > 0')
      // Look at the last 30 days for an accurate recent average
      .andWhere("v.visitDate >= NOW() - INTERVAL '30 days'");

    if (doctorId) {
      query.andWhere('v.doctorId = :doctorId', { doctorId });
    }
    if (branchId) {
      query.andWhere('v.branchId = :branchId', { branchId });
    }

    const result = await query.getRawOne();
    // Default to 15 minutes if there's no data
    return result && result.avgDuration
      ? Math.round(Number(result.avgDuration))
      : 15;
  }

  async createLetter(
    clinicId: string,
    visitId: string,
    userId: string,
    dto: CreateVisitLetterDto,
  ): Promise<VisitLetterEntity> {
    const visit = await this.findOne(clinicId, visitId);
    const resolvedClinicId = clinicId || visit.clinicId;
    const resolvedPatientId = dto.patientId || visit.patientId;
    const doctorId = (dto as any).doctorId || visit.doctorId;
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const qrToken = `LET-${Date.now().toString(36).toUpperCase()}-${randomHex}`;

    const letter = this.letterRepo.create({
      ...dto,
      clinicId: resolvedClinicId,
      patientId: resolvedPatientId,
      visitId,
      doctorId,
      createdById: userId,
      updatedById: userId,
      qrToken,
      includeInReport: dto.includeInReport ?? true,
    });
    return this.letterRepo.save(letter);
  }

  async getLettersByVisit(
    clinicId: string,
    visitId: string,
  ): Promise<VisitLetterEntity[]> {
    const where: any = { visitId };
    if (clinicId) {
      where.clinicId = clinicId;
    }
    return this.letterRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async getLetterById(tokenOrId: string): Promise<VisitLetterEntity> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        tokenOrId,
      );

    const where = isUuid
      ? [{ qrToken: tokenOrId }, { id: tokenOrId }]
      : [{ qrToken: tokenOrId }];

    const letter = await this.letterRepo.findOne({
      where,
      relations: [
        'patient',
        'doctor',
        'doctor.user',
        'doctor.primaryBranch',
        'visit',
        'visit.clinic',
        'visit.branch',
      ],
    });
    if (!letter) {
      throw new NotFoundException(`Letter ${tokenOrId} not found`);
    }
    if (letter.clinicId && !letter.visit?.clinic) {
      try {
        const clinicRepo = this.visitRepo.manager.getRepository('ClinicEntity');
        const clinic = await clinicRepo.findOne({
          where: { id: letter.clinicId },
        });
        if (clinic) {
          if (!letter.visit) {
            letter.visit = { clinic } as any;
          } else {
            letter.visit.clinic = clinic as any;
          }
        }
      } catch {
        // non-blocking fallback
      }
    }
    return letter;
  }

  async updateLetter(
    letterId: string,
    dto: Partial<CreateVisitLetterDto>,
  ): Promise<VisitLetterEntity> {
    const letter = await this.letterRepo.findOne({ where: { id: letterId } });
    if (!letter) {
      throw new NotFoundException(`Letter ${letterId} not found`);
    }
    if (dto.title !== undefined) letter.title = dto.title;
    if (dto.body !== undefined) letter.body = dto.body;
    if (dto.category !== undefined) letter.category = dto.category;
    if (dto.variables !== undefined) letter.variables = dto.variables;
    if (dto.includeInReport !== undefined)
      letter.includeInReport = dto.includeInReport;
    return this.letterRepo.save(letter);
  }

  async deleteLetter(letterId: string): Promise<void> {
    await this.letterRepo.delete(letterId);
  }

  /**
   * Create a letter directly linked to a patient (no visit required).
   * The visitId will be null on the record.
   */
  async createStandaloneLetter(
    clinicId: string,
    userId: string,
    dto: CreateVisitLetterDto & { doctorId?: string },
  ): Promise<VisitLetterEntity> {
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const qrToken = `LET-${Date.now().toString(36).toUpperCase()}-${randomHex}`;

    const letter = this.letterRepo.create({
      ...dto,
      clinicId,
      patientId: dto.patientId,
      visitId: null as any,
      doctorId: dto.doctorId || undefined,
      createdById: userId,
      updatedById: userId,
      qrToken,
      includeInReport: dto.includeInReport ?? false,
    });
    return this.letterRepo.save(letter);
  }

  /** All letters for a given patient (across all visits + standalone) */
  async getLettersByPatient(
    clinicId?: string,
    patientId?: string,
    branchId?: string,
  ): Promise<VisitLetterEntity[]> {
    const qb = this.letterRepo
      .createQueryBuilder('letter')
      .leftJoinAndSelect('letter.visit', 'visit')
      .leftJoinAndSelect('letter.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'doctorUser')
      .where('(letter.patientId = :patientId OR visit.patientId = :patientId)', {
        patientId,
      });

    if (branchId) {
      qb.andWhere('(visit.branchId = :branchId OR visit.branchId IS NULL)', {
        branchId,
      });
    }

    if (clinicId) {
      qb.andWhere(
        '(letter.clinicId = :clinicId OR visit.clinicId = :clinicId OR letter.clinicId IS NULL)',
        { clinicId },
      );
    }

    qb.orderBy('letter.createdAt', 'DESC');
    return qb.getMany();
  }

  async getVisitReportData(clinicId: string, id: string) {
    const visit = await this.findOne(clinicId, id);
    const [letters, medicalDocuments, note] = await Promise.all([
      this.letterRepo.find({
        where: { visitId: id },
        order: { createdAt: 'ASC' },
      }),
      this.medicalDocRepo.find({
        where: { visitId: id, isArchived: false },
        order: { createdAt: 'ASC' },
      }),
      this.noteRepo.findOne({
        where: { visitId: id },
        order: { createdAt: 'DESC' },
      }),
    ]);
    return {
      visit,
      letters,
      medicalDocuments,
      note,
    };
  }

  async verifyReportPublic(id: string) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid) throw new NotFoundException('Consultation report not found');

    const visit = await this.visitRepo.findOne({
      where: { id },
      relations: ['patient', 'doctor', 'doctor.user', 'clinic', 'branch'],
    });
    if (!visit) throw new NotFoundException('Consultation report not found');
    const doctorName = visit.doctor?.user
      ? `Dr. ${visit.doctor.user.firstName} ${visit.doctor.user.lastName}`
      : 'Praticien';
    const patientInitials = visit.patient
      ? `${visit.patient.firstName?.[0] || ''}.${visit.patient.lastName?.[0] || ''}.`
      : 'P.';

    return {
      status: 'VERIFIED',
      documentType: 'CONSULTATION_REPORT',
      id: visit.id,
      clinicName: visit.clinic?.name || 'Cabinet Médical',
      doctorName,
      patientInitials,
      visitDate: visit.visitDate || visit.createdAt,
      verifiedAt: new Date().toISOString(),
    };
  }

  async verifyLetterPublic(tokenOrId: string) {
    if (!tokenOrId) throw new NotFoundException('Document not found or invalid');

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tokenOrId);

    const where = isUuid
      ? [{ qrToken: tokenOrId }, { id: tokenOrId }]
      : [{ qrToken: tokenOrId }];

    const letter = await this.letterRepo.findOne({
      where,
      relations: ['patient', 'doctor', 'doctor.user'],
    });
    if (!letter) throw new NotFoundException('Document not found or invalid');
    const doctorName = letter.doctor?.user
      ? `Dr. ${letter.doctor.user.firstName} ${letter.doctor.user.lastName}`
      : 'Praticien';
    const patientInitials = letter.patient
      ? `${letter.patient.firstName?.[0] || ''}.${letter.patient.lastName?.[0] || ''}.`
      : 'P.';

    return {
      status: 'VERIFIED',
      documentType: 'MEDICAL_CERTIFICATE',
      title: letter.title,
      qrToken: letter.qrToken,
      doctorName,
      patientInitials,
      issuedAt: letter.createdAt,
      verifiedAt: new Date().toISOString(),
    };
  }

  /** Patient portal: completed visits visible to the patient, scoped by branch */
  async getVisitsForPatientPortal(patientId: string, branchId?: string) {
    const qb = this.visitRepo
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .where('v.patientId = :patientId', { patientId })
      .andWhere('v.status = :status', { status: visit_status.COMPLETED });

    if (branchId) {
      qb.andWhere('v.branchId = :branchId', { branchId });
    }

    qb.orderBy('v.visitDate', 'DESC').take(50);

    const visits = await qb.getMany();
    const visitIds = visits.map((v) => v.id);
    const lettersByVisit: Record<string, any[]> = {};
    const docsByVisit: Record<string, any[]> = {};
    if (visitIds.length > 0) {
      const letters = await this.letterRepo.find({
        where: { visitId: In(visitIds) },
        order: { createdAt: 'ASC' },
      });
      letters.forEach((l) => {
        if (!lettersByVisit[l.visitId]) lettersByVisit[l.visitId] = [];
        lettersByVisit[l.visitId].push({
          id: l.id,
          title: l.title,
          category: l.category,
          body: l.body,
          createdAt: l.createdAt,
        });
      });

      const docs = await this.medicalDocRepo.find({
        where: { visitId: In(visitIds), isArchived: false },
        order: { createdAt: 'ASC' },
      });
      docs.forEach((d) => {
        if (!docsByVisit[d.visitId]) docsByVisit[d.visitId] = [];
        docsByVisit[d.visitId].push({
          id: d.id,
          title: d.title,
          documentType: d.documentType,
          fileUrl: d.fileUrl,
          fileExtension: d.fileExtension,
          createdAt: d.createdAt,
        });
      });
    }

    return visits.map((v) => ({
      id: v.id,
      visitDate: v.visitDate,
      visitType: v.visitType,
      status: v.status,
      chiefComplaint: v.chiefComplaint,
      notes: v.notes,
      diagnosis: v.diagnosis ?? [],
      structuredDiagnosis: v.structuredDiagnosis ?? [],
      chronicConditions: v.chronicConditions ?? [],
      vitals: v.vitals,
      medications: v.medications ?? [],
      procedures: v.procedures ?? [],
      referrals: v.referrals ?? [],
      attachmentUrls: v.attachmentUrls ?? [],
      letters: lettersByVisit[v.id] ?? [],
      documents: docsByVisit[v.id] ?? [],
      followUpDate: v.followUpDate,
      durationMinutes: v.durationMinutes,
      doctor: v.doctor?.user
        ? {
            firstName: v.doctor.user.firstName,
            lastName: v.doctor.user.lastName,
          }
        : null,
      branchId: v.branchId,
      createdAt: v.createdAt,
    }));
  }
}
