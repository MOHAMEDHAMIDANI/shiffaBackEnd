import { resolveSpecialty, specialtyStoredValues } from 'src/specialty/catalog/specialty-catalog.service';
import { AvailabilityService } from 'src/working_hours/availability.service';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, In, Repository } from 'typeorm';
import {
  ReferralEntity,
  ReferralMode,
  ReferralStatus,
  ReferralUrgency,
} from './entity/referral.entity';
import { CreateReferralDto } from './dto/referral.dto';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientDoctorEntity, PatientDoctorRelationship } from 'src/patient/entity/patient-doctor.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { VisitService } from 'src/visit/visit.service';
import { ConversationService } from 'src/chat_message/conversation.service';
import { MessageService } from 'src/chat_message/message.service';
import { DocumentPermissionService } from 'src/document_permission/document_permission.service';
import { PermissionPresenterService } from 'src/document_permission/permission-presenter.service';
import {
  NotificationChannel,
  ParticipantType,
  permission_type,
  uploader_type,
} from 'src/common/enum/all.enum';

interface Caller {
  sub: string;
  role?: string;
}

const DEFAULT_ACCESS_DAYS = 90;

@Injectable()
export class ReferralService {
  private readonly logger = new Logger(ReferralService.name);

  constructor(
    @InjectRepository(ReferralEntity) private readonly repo: Repository<ReferralEntity>,
    @InjectRepository(DoctorEntity) private readonly doctorRepo: Repository<DoctorEntity>,
    @InjectRepository(PatientEntity) private readonly patientRepo: Repository<PatientEntity>,
    @InjectRepository(PatientDoctorEntity) private readonly patientDoctorRepo: Repository<PatientDoctorEntity>,
    @InjectRepository(MedicalDocumentEntity) private readonly documentRepo: Repository<MedicalDocumentEntity>,
    @InjectRepository(VisitEntity) private readonly visitRepo: Repository<VisitEntity>,
    private readonly access: PatientAccessService,
    private readonly visits: VisitService,
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
    private readonly permissions: DocumentPermissionService,
    private readonly presenter: PermissionPresenterService,
    private readonly events: EventEmitter2,
    private readonly dataSource: DataSource,
    private readonly availability: AvailabilityService,
  ) {}

  // ── helpers ────────────────────────────────────────────────────────

  private async doctorOf(userId: string): Promise<DoctorEntity> {
    const doc = await this.doctorRepo.findOne({
      where: { userId },
      relations: ['user', 'associations', 'associations.branch', 'associations.branch.clinic', 'primaryBranch', 'primaryBranch.clinic'],
    });
    if (!doc) throw new ForbiddenException('Only doctors can refer patients');
    return doc;
  }

  private doctorName(d?: DoctorEntity | null): string {
    if (!d) return '';
    return `Dr ${(d as any).user?.firstName || ''} ${(d as any).user?.lastName || ''}`.trim();
  }

  private patientName(p?: PatientEntity | null): string {
    if (!p) return '';
    const u: any = (p as any).user;
    return `${p.firstName || u?.firstName || ''} ${p.lastName || u?.lastName || ''}`.trim();
  }

  private clinicIdsOf(d: DoctorEntity): Set<string> {
    const ids = new Set<string>();
    for (const a of (d as any).associations || []) {
      if (a.isActive !== false && a.branch?.clinicId) ids.add(a.branch.clinicId);
    }
    if ((d as any).primaryBranch?.clinicId) ids.add((d as any).primaryBranch.clinicId);
    return ids;
  }

  private notify(eventName: string, recipientIds: (string | null | undefined)[], context: any, data: any) {
    const ids = [...new Set(recipientIds.filter(Boolean))] as string[];
    if (!ids.length) return;
    this.events.emit(eventName, {
      eventName,
      recipientIds: ids,
      channels: [NotificationChannel.IN_APP],
      context,
      data,
    });
  }

  private async linkPatientToDoctor(patientId: string, doctorId: string, branchId: string | null) {
    const existing = await this.patientDoctorRepo.findOne({ where: { patientId, doctorId } });
    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        await this.patientDoctorRepo.save(existing);
      }
      return;
    }
    await this.patientDoctorRepo.save(
      this.patientDoctorRepo.create({
        patientId,
        doctorId,
        branchId: branchId ?? undefined,
        relationship: PatientDoctorRelationship.REFERRING,
        isActive: true,
      }),
    );
  }

  private letterBody(r: ReferralEntity, from: DoctorEntity, patient: PatientEntity, toLabel: string): string {
    const lines = [
      `Cher(e) confrère / consœur${toLabel ? `, ${toLabel}` : ''},`,
      '',
      `Je vous adresse ${this.patientName(patient)} pour : ${r.reason}.`,
    ];
    if (r.question) lines.push('', `Question posée : ${r.question}`);
    if (r.clinicalSummary) lines.push('', 'Résumé clinique :', r.clinicalSummary);
    lines.push('', 'Je vous remercie de votre avis et reste à votre disposition.', '', 'Confraternellement,', this.doctorName(from));
    return lines.join('\n');
  }

  private async load(id: string): Promise<ReferralEntity> {
    const r = await this.repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException('Referral not found');
    return r;
  }

  // ── create ─────────────────────────────────────────────────────────

  async create(caller: Caller, dto: CreateReferralDto) {
    const from = await this.doctorOf(caller.sub);
    if (!(await this.access.canClinicalPatient(caller as any, dto.patientId))) {
      throw new ForbiddenException('You are not treating this patient');
    }
    const patient = await this.patientRepo.findOne({ where: { id: dto.patientId }, relations: ['user'] });
    if (!patient) throw new NotFoundException('Patient not found');

    let to: DoctorEntity | null = null;
    if (dto.mode !== ReferralMode.PAPER) {
      if (!dto.toDoctorId) throw new BadRequestException('Choose the doctor to refer to');
      to = await this.doctorRepo.findOne({
        where: { id: dto.toDoctorId },
        relations: ['user', 'associations', 'associations.branch', 'associations.branch.clinic', 'primaryBranch', 'primaryBranch.clinic'],
      });
      if (!to) throw new NotFoundException('Doctor not found');
      if (to.userId === caller.sub) throw new BadRequestException('You cannot refer a patient to yourself');
    } else if (!dto.toName?.trim() && !dto.specialty?.trim()) {
      throw new BadRequestException('Give the recipient or the specialty for the letter');
    }

    // Branch / clinic of the referral: explicit, else the visit's, else the doctor's primary.
    let visit: VisitEntity | null = null;
    if (dto.visitId) {
      visit = await this.visitRepo.findOne({ where: { id: dto.visitId } });
      if (!visit || visit.patientId !== patient.id) throw new BadRequestException('Visit does not belong to this patient');
    }
    const fromBranchId = dto.branchId || (visit as any)?.branchId || from.primaryBranchId || null;
    let fromClinicId = dto.clinicId || (visit as any)?.clinicId || (from as any).primaryBranch?.clinicId || null;
    if (!fromClinicId && fromBranchId) {
      const row = await this.dataSource.query(`SELECT clinic_id FROM clinic_branch WHERE id = $1`, [fromBranchId]);
      fromClinicId = row?.[0]?.clinic_id ?? null;
    }

    // Internal ⇔ the colleague works in the referring clinic.
    let mode = dto.mode;
    if (to && fromClinicId) {
      const sameClinic = this.clinicIdsOf(to).has(fromClinicId);
      if (mode === ReferralMode.INTERNAL && !sameClinic) mode = ReferralMode.NETWORK;
      if (mode === ReferralMode.NETWORK && sameClinic) mode = ReferralMode.INTERNAL;
    }

    // Only the patient's own documents can be shared.
    const docIds = [...new Set(dto.sharedDocumentIds || [])];
    if (docIds.length) {
      const docs = await this.documentRepo.find({ where: { id: In(docIds) }, select: ['id', 'patientId', 'userId'] as any });
      const ok = docs.length === docIds.length && docs.every(
        (d) => d.patientId === patient.id || (!!patient.userId && d.userId === patient.userId),
      );
      if (!ok) throw new BadRequestException('Some documents do not belong to this patient');
    }

    const toClinicId = to
      ? (to as any).primaryBranch?.clinicId || [...this.clinicIdsOf(to)][0] || null
      : null;
    // never refer to a facility that is closed (vacation, suspended…)
    if (toClinicId) await this.availability.assertOpen({ clinicId: toClinicId });

    let referral = await this.repo.save(
      this.repo.create({
        patientId: patient.id,
        fromDoctorId: from.id,
        fromUserId: caller.sub,
        fromClinicId,
        fromBranchId,
        visitId: visit?.id ?? null,
        toDoctorId: to?.id ?? null,
        toUserId: to?.userId ?? null,
        toClinicId,
        toName: dto.toName?.trim() || null,
        mode,
        specialty:
          resolveSpecialty(dto.specialty) ??
          (dto.specialty?.trim() || resolveSpecialty(to?.specialization) || to?.specialization || null),
        urgency: dto.urgency ?? ReferralUrgency.ROUTINE,
        reason: dto.reason.trim(),
        clinicalSummary: dto.clinicalSummary?.trim() || null,
        question: dto.question?.trim() || null,
        sharedDocumentIds: docIds,
        sharedItems: dto.sharedItems || [],
        status: mode === ReferralMode.PAPER ? ReferralStatus.COMPLETED : ReferralStatus.SENT,
        accessExpiresAt:
          mode === ReferralMode.NETWORK
            ? new Date(Date.now() + (dto.accessDays ?? DEFAULT_ACCESS_DAYS) * 86400000)
            : null,
      }),
    );

    // Orientation letter (printable, signable) when there is a visit to attach it to.
    if (visit) {
      try {
        const toLabel = to ? this.doctorName(to) : referral.toName || referral.specialty || '';
        const letter = await this.visits.createLetter(fromClinicId, visit.id, caller.sub, {
          patientId: patient.id,
          category: 'orientation',
          title: `Lettre d'orientation${referral.specialty ? ' — ' + referral.specialty : ''}`,
          body: this.letterBody(referral, from, patient, toLabel),
          variables: { referralId: referral.id },
          includeInReport: true,
        } as any);
        referral.letterId = letter.id;
        const refs = Array.isArray((visit as any).referrals) ? (visit as any).referrals : [];
        refs.push({
          referralId: referral.id,
          mode,
          toDoctorId: to?.id ?? null,
          toName: to ? this.doctorName(to) : referral.toName,
          specialty: referral.specialty,
          urgency: referral.urgency,
          reason: referral.reason,
          letterId: letter.id,
          createdAt: new Date().toISOString(),
        });
        await this.visitRepo.update(visit.id, { referrals: refs } as any);
      } catch (e: any) {
        this.logger.warn(`Referral ${referral.id}: letter not created (${e.message})`);
      }
    } else if (mode === ReferralMode.PAPER) {
      await this.repo.delete(referral.id);
      throw new BadRequestException('Save the consultation first: the paper referral is printed from the visit');
    }

    if (to) {
      // Internal colleagues see the patient straight away (same clinic access).
      if (mode === ReferralMode.INTERNAL) await this.linkPatientToDoctor(patient.id, to.id, fromBranchId);

      // Shared thread so both doctors can discuss the case.
      try {
        const conv = await this.conversations.getOrCreateDoctorDoctorConversation(caller.sub, to.userId, caller.sub);
        referral.conversationId = conv.id;
        await this.messages.sendSystemMessage({
          conversationId: conv.id,
          action: 'REFERRAL',
          triggeredBy: caller.sub,
          triggeredByType: ParticipantType.DOCTOR,
          content: `${this.doctorName(from)} → ${this.patientName(patient)} : ${referral.reason}`,
          metadata: {
            referralId: referral.id,
            patientName: this.patientName(patient),
            fromName: this.doctorName(from),
            reason: referral.reason,
            urgency: referral.urgency,
            mode,
            documentCount: docIds.length,
          },
        });
      } catch (e: any) {
        this.logger.warn(`Referral ${referral.id}: conversation not created (${e.message})`);
      }

      this.notify('referral.received', [to.userId], {
        fromName: this.doctorName(from),
        patientName: this.patientName(patient),
        reason: referral.reason,
      }, { referralId: referral.id, url: `/Doctor/PatientManagement?tab=referrals&id=${referral.id}` });
    }

    referral = await this.repo.save(referral);
    return this.presentOne(referral);
  }

  // ── responses ─────────────────────────────────────────────────────

  async accept(caller: Caller, id: string, note?: string) {
    const r = await this.load(id);
    if (r.toUserId !== caller.sub) throw new ForbiddenException('Only the receiving doctor can accept');
    if (r.status !== ReferralStatus.SENT) throw new BadRequestException('This referral is no longer pending');

    r.status = ReferralStatus.ACCEPTED;
    r.respondedAt = new Date();
    r.responseNote = note?.trim() || null;
    await this.repo.save(r);

    const patient = await this.patientRepo.findOne({ where: { id: r.patientId }, relations: ['user'] });
    const to = await this.doctorRepo.findOne({ where: { id: r.toDoctorId! }, relations: ['user'] });
    const from = await this.doctorRepo.findOne({ where: { id: r.fromDoctorId }, relations: ['user'] });

    if (r.toDoctorId) await this.linkPatientToDoctor(r.patientId, r.toDoctorId, null);

    // Network referral: the chosen documents become viewable until accessExpiresAt.
    if (r.mode === ReferralMode.NETWORK && r.sharedDocumentIds?.length) {
      await this.permissions.shareDocuments({
        documentIds: r.sharedDocumentIds,
        granteeId: caller.sub,
        granteeType: uploader_type.DOCTOR,
        permission: permission_type.VIEW,
        expiresAt: r.accessExpiresAt || new Date(Date.now() + DEFAULT_ACCESS_DAYS * 86400000),
        purpose: `Referral ${r.id}`,
        patientId: patient?.userId ?? null,
      }, r.fromUserId);
      if (patient?.userId) {
        this.notify('referral.patient_informed', [patient.userId], {
          fromName: this.doctorName(from), toName: this.doctorName(to),
        }, { referralId: r.id, url: '/User/accessRequests' });
      }
    }

    await this.postStatus(r, 'REFERRAL_ACCEPTED', caller.sub);
    this.notify('referral.accepted', [r.fromUserId], {
      toName: this.doctorName(to), patientName: this.patientName(patient),
    }, { referralId: r.id, url: `/Doctor/PatientManagement?tab=referrals&id=${r.id}` });
    return this.presentOne(r);
  }

  async decline(caller: Caller, id: string, note?: string) {
    const r = await this.load(id);
    if (r.toUserId !== caller.sub) throw new ForbiddenException('Only the receiving doctor can decline');
    if (r.status !== ReferralStatus.SENT) throw new BadRequestException('This referral is no longer pending');
    r.status = ReferralStatus.DECLINED;
    r.respondedAt = new Date();
    r.responseNote = note?.trim() || null;
    await this.repo.save(r);
    const [patient, to] = await Promise.all([
      this.patientRepo.findOne({ where: { id: r.patientId }, relations: ['user'] }),
      this.doctorRepo.findOne({ where: { id: r.toDoctorId! }, relations: ['user'] }),
    ]);
    await this.postStatus(r, 'REFERRAL_DECLINED', caller.sub);
    this.notify('referral.declined', [r.fromUserId], {
      toName: this.doctorName(to), patientName: this.patientName(patient),
    }, { referralId: r.id, url: `/Doctor/PatientManagement?tab=referrals&id=${r.id}` });
    return this.presentOne(r);
  }

  async complete(caller: Caller, id: string, note?: string) {
    const r = await this.load(id);
    if (r.toUserId !== caller.sub) throw new ForbiddenException('Only the receiving doctor can complete');
    if (r.status !== ReferralStatus.ACCEPTED) throw new BadRequestException('Accept the referral first');
    r.status = ReferralStatus.COMPLETED;
    r.completedAt = new Date();
    if (note?.trim()) r.responseNote = note.trim();
    await this.repo.save(r);
    const [patient, to] = await Promise.all([
      this.patientRepo.findOne({ where: { id: r.patientId }, relations: ['user'] }),
      this.doctorRepo.findOne({ where: { id: r.toDoctorId! }, relations: ['user'] }),
    ]);
    await this.postStatus(r, 'REFERRAL_COMPLETED', caller.sub);
    this.notify('referral.completed', [r.fromUserId], {
      toName: this.doctorName(to), patientName: this.patientName(patient),
    }, { referralId: r.id, url: `/Doctor/PatientManagement?tab=referrals&id=${r.id}` });
    return this.presentOne(r);
  }

  async cancel(caller: Caller, id: string) {
    const r = await this.load(id);
    if (r.fromUserId !== caller.sub) throw new ForbiddenException('Only the referring doctor can cancel');
    if (![ReferralStatus.SENT, ReferralStatus.ACCEPTED].includes(r.status)) {
      throw new BadRequestException('This referral can no longer be cancelled');
    }
    const wasAccepted = r.status === ReferralStatus.ACCEPTED;
    r.status = ReferralStatus.CANCELLED;
    await this.repo.save(r);

    // Withdraw the document access granted through this referral.
    if (wasAccepted && r.toUserId && r.sharedDocumentIds?.length) {
      const grants: { id: string }[] = await this.dataSource.query(
        `SELECT id FROM document_permission WHERE "granteeId" = $1 AND document_id = ANY($2) AND "isActive" = true AND purpose = $3`,
        [r.toUserId, r.sharedDocumentIds, `Referral ${r.id}`],
      );
      for (const g of grants) await this.permissions.revokePermission(g.id, caller.sub, 'Referral cancelled');
    }

    const patient = await this.patientRepo.findOne({ where: { id: r.patientId }, relations: ['user'] });
    const from = await this.doctorRepo.findOne({ where: { id: r.fromDoctorId }, relations: ['user'] });
    await this.postStatus(r, 'REFERRAL_CANCELLED', caller.sub);
    this.notify('referral.cancelled', [r.toUserId], {
      fromName: this.doctorName(from), patientName: this.patientName(patient),
    }, { referralId: r.id, url: `/Doctor/PatientManagement?tab=referrals&id=${r.id}` });
    return this.presentOne(r);
  }

  private async postStatus(r: ReferralEntity, action: string, by: string) {
    if (!r.conversationId) return;
    await this.messages.sendSystemMessage({
      conversationId: r.conversationId,
      action,
      triggeredBy: by,
      triggeredByType: ParticipantType.DOCTOR,
      metadata: { referralId: r.id, note: r.responseNote },
    }).catch((e) => this.logger.warn(`Referral ${r.id}: status message failed (${e.message})`));
  }

  // ── reads ──────────────────────────────────────────────────────────

  async incoming(caller: Caller, status?: string) {
    const where: any = { toUserId: caller.sub };
    if (status) where.status = status;
    return this.present(await this.repo.find({ where, order: { createdAt: 'DESC' }, take: 200 }));
  }

  async outgoing(caller: Caller, status?: string) {
    const where: any = { fromUserId: caller.sub };
    if (status) where.status = status;
    return this.present(await this.repo.find({ where, order: { createdAt: 'DESC' }, take: 200 }));
  }

  async forPatient(caller: Caller, patientId: string) {
    if (!(await this.access.canReadPatient(caller as any, patientId))) throw new ForbiddenException();
    return this.present(await this.repo.find({ where: { patientId }, order: { createdAt: 'DESC' } }));
  }

  async counts(caller: Caller) {
    const rows: { status: string; n: string }[] = await this.dataSource.query(
      `SELECT status, COUNT(*) AS n FROM referral WHERE to_user_id = $1 GROUP BY status`,
      [caller.sub],
    );
    const by = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
    return { pending: by.SENT || 0, active: by.ACCEPTED || 0 };
  }

  async getOne(caller: Caller, id: string) {
    const r = await this.load(id);
    const allowed =
      r.fromUserId === caller.sub ||
      r.toUserId === caller.sub ||
      (await this.access.canReadPatient(caller as any, r.patientId));
    if (!allowed) throw new ForbiddenException();
    return this.presentOne(r);
  }

  /** Shiffa doctors to refer to; colleagues (same clinic) first. */
  async searchDoctors(caller: Caller, q?: string, specialty?: string) {
    const me = await this.doctorRepo.findOne({
      where: { userId: caller.sub },
      relations: ['associations', 'associations.branch', 'primaryBranch'],
    });
    const myClinics = me ? this.clinicIdsOf(me) : new Set<string>();
    const qb = this.doctorRepo
      .createQueryBuilder('d')
      .leftJoinAndSelect('d.user', 'u')
      .leftJoinAndSelect('d.associations', 'a', 'a.isActive = true')
      .leftJoinAndSelect('a.branch', 'b')
      .leftJoinAndSelect('b.clinic', 'c')
      .leftJoinAndSelect('d.primaryBranch', 'pb')
      .leftJoinAndSelect('pb.clinic', 'pc')
      .where('d.userId <> :me', { me: caller.sub });
    const needle = q?.trim();
    if (needle) {
      qb.andWhere(`(u.firstName ILIKE :q OR u.lastName ILIKE :q OR CONCAT(u.firstName, ' ', u.lastName) ILIKE :q OR d.specialization ILIKE :q OR c.name ILIKE :q)`, { q: `%${needle}%` });
    }
    if (specialty?.trim()) {
      const key = resolveSpecialty(specialty);
      if (key) qb.andWhere('LOWER(d.specialization) IN (:...sps)', { sps: specialtyStoredValues(key) });
      else qb.andWhere('d.specialization ILIKE :sp', { sp: `%${specialty.trim()}%` });
    }
    const doctors = await qb.orderBy('u.lastName', 'ASC').take(60).getMany();
    // on leave today → shown with the return date (a referral has no date, so it is not blocked)
    const onLeave = new Map<string, string | null>();
    await Promise.all(
      doctors.map(async (d: any) => {
        const a = await this.availability.closure({ doctorId: d.id });
        if (a.closed && a.reason === 'DOCTOR_ON_LEAVE') onLeave.set(d.id, a.until ?? null);
      }),
    );
    return doctors
      .map((d: any) => {
        const clinics = new Map<string, { id: string; name: string; branch?: string }>();
        for (const a of d.associations || []) {
          if (a.branch?.clinic) clinics.set(a.branch.clinic.id, { id: a.branch.clinic.id, name: a.branch.clinic.name, branch: a.branch.commune || a.branch.name });
        }
        if (d.primaryBranch?.clinic && !clinics.has(d.primaryBranch.clinic.id)) {
          clinics.set(d.primaryBranch.clinic.id, { id: d.primaryBranch.clinic.id, name: d.primaryBranch.clinic.name });
        }
        const isColleague = [...clinics.keys()].some((id) => myClinics.has(id));
        return {
          id: d.id,
          userId: d.userId,
          name: this.doctorName(d),
          specialization: d.specialization,
          photoUrl: d.profileImageUrl,
          isVerified: d.isVerified,
          clinics: [...clinics.values()],
          isColleague,
          onLeaveUntil: onLeave.has(d.id) ? onLeave.get(d.id) ?? 'unknown' : null,
        };
      })
      .sort((a, b) => Number(b.isColleague) - Number(a.isColleague));
  }

  // ── presentation ───────────────────────────────────────────────────

  private async presentOne(r: ReferralEntity) {
    const [p] = await this.present([r]);
    return p;
  }

  private async present(rows: ReferralEntity[]) {
    if (!rows.length) return [];
    const doctorIds = [...new Set(rows.flatMap((r) => [r.fromDoctorId, r.toDoctorId]).filter(Boolean))] as string[];
    const patientIds = [...new Set(rows.map((r) => r.patientId))];
    const docIds = [...new Set(rows.flatMap((r) => r.sharedDocumentIds || []))];
    const [doctors, patients, docs] = await Promise.all([
      this.doctorRepo.find({ where: { id: In(doctorIds) }, relations: ['user', 'primaryBranch', 'primaryBranch.clinic'] }),
      this.patientRepo.find({ where: { id: In(patientIds) }, relations: ['user'] }),
      docIds.length
        ? this.documentRepo.find({ where: { id: In(docIds) }, relations: ['branch', 'branch.clinic', 'uploader'] })
        : Promise.resolve([] as MedicalDocumentEntity[]),
    ]);
    const dMap = new Map(doctors.map((d) => [d.id, d]));
    const pMap = new Map(patients.map((p) => [p.id, p]));
    const docMap = new Map(docs.map((d) => [d.id, this.presenter.summarizeDocument(d)]));
    const person = (d?: DoctorEntity) =>
      d
        ? {
            id: d.id,
            userId: d.userId,
            name: this.doctorName(d),
            specialization: d.specialization,
            photoUrl: d.profileImageUrl,
            clinicName: (d as any).primaryBranch?.clinic?.name ?? null,
          }
        : null;
    return rows.map((r) => {
      const p: any = pMap.get(r.patientId);
      return {
        ...r,
        from: person(dMap.get(r.fromDoctorId)),
        to: r.toDoctorId ? person(dMap.get(r.toDoctorId)) : null,
        patient: p
          ? {
              id: p.id,
              userId: p.userId,
              name: this.patientName(p),
              dateOfBirth: p.dateOfBirth,
              gender: p.gender,
              bloodType: p.bloodType,
              allergies: p.allergies || [],
              chronicConditions: p.chronicConditions || [],
              hasAccount: !!p.userId,
            }
          : null,
        documents: (r.sharedDocumentIds || [])
          .map((id) => docMap.get(id))
          .filter(Boolean)
          .map(({ userId, patientId, ...rest }: any) => rest),
        accessActive:
          r.mode === ReferralMode.NETWORK &&
          r.status === ReferralStatus.ACCEPTED &&
          !!r.accessExpiresAt &&
          new Date(r.accessExpiresAt).getTime() > Date.now(),
      };
    });
  }
}
