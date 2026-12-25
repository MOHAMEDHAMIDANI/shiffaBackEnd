import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'crypto';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { ImagingStudyEntity, ImagingStudySource } from './entity/imaging_study.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { ExamRedoService } from 'src/orders/exam-redo.service';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { ancillary_order_status, ancillary_order_type } from 'src/common/enum/all.enum';

export interface StudyInfo {
  studyInstanceUid?: string | null;
  documentId?: string | null;
  seriesCount?: number | null;
  imageCount?: number | null;
  modality?: string | null;
  studyDescription?: string | null;
  bodyPart?: string | null;
  studyDate?: string | Date | null;
}

type NewStudy = StudyInfo & {
  source: ImagingStudySource;
  patientId: string | null;
  orderId: string | null;
  branchId: string | null;
  createdBy?: string | null;
};

/** Neither replaced by a redo nor waiting for a decision: what doctors and patients see. */
const CURRENT = `s.superseded_at IS NULL AND s.review_state IS DISTINCT FROM 'PENDING'`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v: unknown, n: number) => (v === undefined || v === null || v === '' ? null : String(v).slice(0, n));
const toDate = (v: unknown) => {
  if (!v) return null;
  const d = new Date(v as any);
  return isNaN(d.getTime()) ? null : d;
};

/**
 * Patient imaging: every study of a patient, whatever its source (scanner via
 * the gateway, CD/USB/ZIP upload, device in a clinic). Images are a
 * medical_document; the report is the radiology result of the linked order.
 */
@Injectable()
export class ImagingStudyService {
  private readonly logger = new Logger(ImagingStudyService.name);

  constructor(
    @InjectRepository(ImagingStudyEntity) private readonly repo: Repository<ImagingStudyEntity>,
    @InjectRepository(AncillaryOrderEntity) private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(RadiologyResultEntity) private readonly resultRepo: Repository<RadiologyResultEntity>,
    @InjectRepository(MedicalDocumentEntity) private readonly docRepo: Repository<MedicalDocumentEntity>,
    @InjectRepository(PatientEntity) private readonly patientRepo: Repository<PatientEntity>,
    private readonly access: PatientAccessService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
    private readonly redo: ExamRedoService,
  ) {}

  // ─── Gateway ─────────────────────────────────────────────────────────────

  /**
   * Records a study received from a facility's gateway. Matched studies are
   * linked to their order (report row + order status); unmatched ones stay
   * on the facility's main branch so staff can open and attach them.
   */
  async recordGatewayStudy(clinicId: string, info: StudyInfo, matched: AncillaryOrderEntity | null) {
    const known = await this.knownStudy(clinicId, info.studyInstanceUid);
    // Staff already put this study somewhere: more of its images follow it, whatever number the scanner sends.
    let order = matched;
    if (known?.orderId && known.orderId !== matched?.id) {
      order = (await this.orderRepo.findOne({ where: { id: known.orderId }, relations: ['patient'] })) ?? matched;
    } else if (known && !known.orderId && known.reviewState === 'RESOLVED') {
      order = null; // "wrong exam": stays in the unmatched list
    }
    const branchId = order?.branchId ?? known?.branchId ?? (await this.mainBranchId(clinicId));
    if (!order && info.documentId && branchId) {
      await this.docRepo.update(info.documentId, { branchId });
    }
    return this.store(clinicId, order, known, {
      ...info,
      source: 'SCANNER',
      patientId: order?.patientId ?? null,
      orderId: order?.id ?? null,
      branchId,
    });
  }

  /** The current row of a study: the one waiting for a decision, else the latest not replaced. */
  private async knownStudy(clinicId: string, uid?: string | null): Promise<ImagingStudyEntity | null> {
    const studyInstanceUid = clip(uid, 128);
    if (!studyInstanceUid) return null;
    const rows = await this.repo.find({
      where: { clinicId, studyInstanceUid, supersededAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    return rows.find((r) => r.reviewState === 'PENDING') ?? rows[0] ?? null;
  }

  /**
   * One path for every arrival (scanner, attach, import). An exam already sent or signed is
   * never changed: its new images wait for a staff decision. Before that they become the
   * exam's images, and other studies of the exam are kept as replaced.
   */
  private async store(
    clinicId: string,
    order: AncillaryOrderEntity | null,
    known: ImagingStudyEntity | null,
    data: NewStudy,
    /** The row itself changes exam (staff decision). Otherwise a study of another exam stays there. */
    move = false,
  ) {
    if (!order) return this.writeStudy(clinicId, known, data);
    const elsewhere = !move && !!known?.orderId && known.orderId !== order.id;
    if (await this.redo.isDelivered(order.id)) return this.holdForReview(clinicId, order, elsewhere ? null : known, data);
    await this.linkToOrder(order, data);
    const study = elsewhere
      ? await this.writeStudy(clinicId, null, data, 'RESOLVED')
      : await this.writeStudy(clinicId, known, data);
    await this.repo.query(
      `UPDATE imaging_study SET superseded_at = now(), superseded_reason = NULL, updated_at = now()
        WHERE order_id = $1 AND id <> $2 AND superseded_at IS NULL AND review_state IS DISTINCT FROM 'PENDING'`,
      [order.id, study.id],
    );
    return study;
  }

  private async holdForReview(clinicId: string, order: AncillaryOrderEntity, known: ImagingStudyEntity | null, data: NewStudy) {
    const onThisExam = known?.orderId === order.id;
    // The gateway sent again what the exam already has.
    if (
      onThisExam &&
      (!data.documentId ||
        data.documentId === known!.documentId ||
        (known!.documentId && !!data.imageCount && data.imageCount === known!.imageCount))
    ) {
      return known!;
    }
    // Same study with more images: a second row, so the archive the doctor received stays linked.
    const row = known && (known.reviewState === 'PENDING' || !onThisExam) ? known : null;
    const firstTime = !(row?.reviewState === 'PENDING' && onThisExam);
    if (data.documentId && data.branchId) await this.docRepo.update(data.documentId, { branchId: data.branchId });
    const study = await this.writeStudy(clinicId, row, data, 'PENDING');
    if (firstTime) {
      this.logger.log(`New images for exam ${order.accessionNumber}, already sent: waiting for a decision`);
      await this.redo.notifyLateImages(order).catch((e) => this.logger.warn(`Late images notice failed: ${e?.message}`));
    }
    return study;
  }

  /** Images of an exam not sent yet: result row, archive ownership, order status. */
  private async linkToOrder(order: AncillaryOrderEntity, info: StudyInfo) {
    let result = await this.resultRepo.findOne({ where: { orderId: order.id, parentResultId: IsNull() } });
    if (!result) result = this.resultRepo.create({ orderId: order.id });
    if (info.studyInstanceUid) result.dicomStudyInstanceUid = info.studyInstanceUid;
    result.studyDate = result.studyDate ?? toDate(info.studyDate) ?? new Date();
    if (info.seriesCount) result.dicomSeriesCount = info.seriesCount;
    if (info.imageCount) result.dicomImageCount = info.imageCount;
    if (info.documentId) result.resultDocumentId = info.documentId;
    await this.resultRepo.save(result);

    await this.claimDocument(order, info.documentId);

    // Images received: ready to read. Never move a finished order backwards.
    if (
      [
        ancillary_order_status.SCHEDULED,
        ancillary_order_status.SUBMITTED,
        ancillary_order_status.RECEIVED,
        ancillary_order_status.IN_PROGRESS,
      ].includes(order.status)
    ) {
      await this.orderRepo.update(order.id, { status: ancillary_order_status.RESULT_READY });
      this.events.emit('ris.study.received', {
        clinicId: order.destinationClinicId ?? order.clinicId,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
      });
    }
  }

  /** The archive belongs to the exam's patient and branch. */
  private async claimDocument(order: AncillaryOrderEntity, documentId?: string | null) {
    if (!documentId) return;
    const patient = order.patient ?? (await this.patientRepo.findOne({ where: { id: order.patientId }, select: ['id', 'userId'] }));
    await this.docRepo.update(documentId, {
      ...(order.patientId ? { patientId: order.patientId } : {}),
      ...(patient?.userId ? { userId: patient.userId } : {}),
      ...(order.branchId ? { branchId: order.branchId } : {}),
      ...(order.requesterId ? { uploaderId: order.requesterId } : {}),
    });
  }

  private async writeStudy(clinicId: string, known: ImagingStudyEntity | null, data: NewStudy, reviewState?: 'PENDING' | 'RESOLVED') {
    const study =
      known ??
      this.repo.create({
        clinicId,
        studyInstanceUid: clip(data.studyInstanceUid, 128),
        source: data.source,
        createdBy: data.createdBy ?? null,
      });
    if (reviewState) study.reviewState = reviewState;
    study.patientId = data.patientId ?? study.patientId ?? null;
    study.orderId = data.orderId ?? study.orderId ?? null;
    study.branchId = data.branchId ?? study.branchId ?? null;
    if (data.documentId) study.documentId = data.documentId;
    study.modality = clip(data.modality, 32) ?? study.modality ?? null;
    study.description = clip(data.studyDescription, 255) ?? study.description ?? null;
    study.bodyPart = clip(data.bodyPart, 128) ?? study.bodyPart ?? null;
    study.studyDate = toDate(data.studyDate) ?? study.studyDate ?? new Date();
    if (data.seriesCount) study.seriesCount = data.seriesCount;
    if (data.imageCount) study.imageCount = data.imageCount;
    return this.repo.save(study);
  }

  private async mainBranchId(clinicId: string): Promise<string | null> {
    const [row] = await this.dataSource.query(
      `SELECT id FROM clinic_branch WHERE clinic_id = $1 ORDER BY "isMainBranch" DESC, "createdAt" ASC LIMIT 1`,
      [clinicId],
    ).catch(() => []);
    return row?.id ?? null;
  }

  // ─── Staff ───────────────────────────────────────────────────────────────

  /**
   * Studies of a patient visible from a facility: its own studies, studies of
   * exams it ordered, and reports shared with it.
   */
  async listForPatient(user: any, facilityId: string, patientId: string) {
    if (!UUID_RE.test(facilityId || '') || !UUID_RE.test(patientId || '')) throw new BadRequestException('Invalid id');
    if (!(await this.access.canAccessClinic(user, facilityId)) || !(await this.access.canReadPatient(user, patientId))) {
      throw new ForbiddenException('No access to this patient');
    }
    const clinicId = await this.access.resolveToClinicId(facilityId);
    return this.query(
      `s.patient_id = $1 AND ${CURRENT} AND (
         s.clinic_id = $2 OR o.clinic_id = $2 OR o.ordering_clinic_id = $2
         OR EXISTS (SELECT 1 FROM radiology_result_share sh WHERE sh.order_id = o.id AND sh.shared_with_clinic_id = $2)
       )`,
      [patientId, clinicId],
    );
  }

  /** Gateway studies not matched to an exam yet (technician tray). */
  async unmatched(user: any, facilityId: string) {
    const clinicId = await this.assertPerform(user, facilityId);
    return this.query(`s.clinic_id = $1 AND s.patient_id IS NULL`, [clinicId]);
  }

  /** Attaches a study to an exam of the facility, or directly to a patient. */
  async attach(user: any, facilityId: string, studyId: string, body: { orderId?: string; patientId?: string }) {
    const clinicId = await this.assertPerform(user, facilityId);
    const study = await this.repo.findOne({ where: { id: studyId, clinicId } });
    if (!study) throw new NotFoundException('Study not found');

    if (body?.orderId) {
      const order = await this.orderRepo.findOne({
        where: [
          { id: body.orderId, destinationClinicId: clinicId },
          { id: body.orderId, clinicId, destinationClinicId: IsNull() },
        ],
        relations: ['patient'],
      });
      if (!order || order.type !== ancillary_order_type.RADIOLOGY) throw new NotFoundException('Exam not found in this facility');
      if (study.orderId) {
        throw new BadRequestException({ code: 'STUDY_ALREADY_ATTACHED', message: 'These images already belong to an exam.' });
      }
      return this.store(clinicId, order, study, {
        ...study,
        studyDescription: study.description,
        orderId: order.id,
        patientId: order.patientId,
        branchId: order.branchId ?? study.branchId,
      });
    } else if (body?.patientId) {
      if (!(await this.access.canReadPatient(user, body.patientId))) throw new ForbiddenException('No access to this patient');
      const patient = await this.patientRepo.findOne({ where: { id: body.patientId }, select: ['id', 'userId'] });
      if (!patient) throw new NotFoundException('Patient not found');
      study.patientId = patient.id;
      if (study.documentId) {
        await this.docRepo.update(study.documentId, { patientId: patient.id, ...(patient.userId ? { userId: patient.userId } : {}) });
      }
    } else {
      throw new BadRequestException('orderId or patientId is required');
    }
    return this.repo.save(study);
  }

  /**
   * Registers images imported by staff (CD/USB/ZIP) or produced by a clinic
   * device. The archive was uploaded first through the documents API.
   */
  async register(
    user: any,
    facilityId: string,
    dto: StudyInfo & { patientId: string; documentId: string; orderId?: string; source?: ImagingStudySource; sharedWithPatient?: boolean },
  ) {
    if (!UUID_RE.test(dto?.patientId || '') || !UUID_RE.test(dto?.documentId || '')) {
      throw new BadRequestException('patientId and documentId are required');
    }
    if (!(await this.access.canAccessClinic(user, facilityId)) || !(await this.access.canContributePatient(user, dto.patientId))) {
      throw new ForbiddenException('No access to this patient');
    }
    const clinicId = await this.access.resolveToClinicId(facilityId);
    const doc = await this.docRepo.findOne({ where: { id: dto.documentId }, select: ['id', 'patientId', 'uploaderId', 'branchId'] });
    if (!doc || (doc.patientId !== dto.patientId && doc.uploaderId !== user.sub)) {
      throw new ForbiddenException('This file does not belong to the patient');
    }

    let order: AncillaryOrderEntity | null = null;
    if (dto.orderId) {
      order = await this.orderRepo.findOne({ where: { id: dto.orderId }, relations: ['patient'] });
      const ownsOrder = order && (order.destinationClinicId === clinicId || order.clinicId === clinicId);
      if (!order || !ownsOrder || order.patientId !== dto.patientId || order.type !== ancillary_order_type.RADIOLOGY) {
        throw new BadRequestException('Exam not found for this patient');
      }
    } else if (!doc.patientId) {
      const patient = await this.patientRepo.findOne({ where: { id: dto.patientId }, select: ['id', 'userId'] });
      await this.docRepo.update(doc.id, { patientId: dto.patientId, ...(patient?.userId ? { userId: patient.userId } : {}) });
    }

    const known = await this.knownStudy(clinicId, dto.studyInstanceUid);
    if (known?.patientId && known.patientId !== dto.patientId) {
      throw new BadRequestException({ code: 'STUDY_OTHER_PATIENT', message: "These images are already in another patient's record." });
    }
    // The same images are already in an exam: its rules apply.
    if (!order && known?.orderId) order = await this.orderRepo.findOne({ where: { id: known.orderId }, relations: ['patient'] });

    const source: ImagingStudySource = dto.source === 'DEVICE' ? 'DEVICE' : 'UPLOAD';
    const study = await this.store(clinicId, order, known, {
      ...dto,
      source,
      patientId: dto.patientId,
      orderId: order?.id ?? null,
      branchId: order?.branchId ?? doc.branchId ?? (await this.mainBranchId(clinicId)),
      createdBy: user.sub,
    });
    if (dto.sharedWithPatient === false && study.sharedWithPatient) {
      study.sharedWithPatient = false;
      await this.repo.save(study);
    }
    return study;
  }

  // ─── Redo ────────────────────────────────────────────────────────────────

  /** Images waiting for a decision in this facility, with the exam they arrived for. */
  async waiting(user: any, facilityId: string) {
    const clinicId = await this.assertPerform(user, facilityId);
    const rows = await this.query(`s.clinic_id = $1 AND s.review_state = 'PENDING' AND s.order_id IS NOT NULL`, [clinicId]);
    if (!rows.length) return [];
    // Names are encrypted in the database: read through the entity.
    const patients = await this.patientRepo.find({ where: { id: In([...new Set(rows.map((r) => r.patientId).filter(Boolean))]) } });
    const names = new Map(patients.map((p) => [p.id, [p.lastName, p.firstName].filter(Boolean).join(' ')]));
    return rows.map((r) => ({ ...r, patientName: names.get(r.patientId) ?? '' }));
  }

  /** Every set of images of an exam, with the replaced and waiting ones: its imaging team only. */
  async forExam(user: any, orderId: string) {
    await this.assertExamTeam(user, orderId);
    return this.query(`s.order_id = $1`, [orderId]);
  }

  /** What to do with images that arrived after the exam was sent. */
  async resolve(user: any, studyId: string, action: 'REDO' | 'EXTRA' | 'WRONG_EXAM') {
    const study = await this.repo.findOne({ where: { id: studyId } });
    if (!study) throw new NotFoundException('Study not found');
    if (study.orderId) await this.assertExamTeam(user, study.orderId);
    else await this.assertPerform(user, study.clinicId);
    // Two people deciding at once: the first wins.
    const claimed = await this.repo.update({ id: studyId, reviewState: 'PENDING' }, { reviewState: 'RESOLVED' });
    if (!claimed.affected || !study.orderId) {
      throw new BadRequestException({ code: 'STUDY_ALREADY_RESOLVED', message: 'Someone already decided what to do with these images.' });
    }
    try {
      return await this.applyDecision(study, action);
    } catch (e) {
      await this.repo.update({ id: studyId, orderId: study.orderId }, { reviewState: 'PENDING' });
      throw e;
    }
  }

  private async applyDecision(study: ImagingStudyEntity, action: 'REDO' | 'EXTRA' | 'WRONG_EXAM') {
    const first = await this.orderRepo.findOne({ where: { id: study.orderId! }, relations: ['patient'] });
    if (!first) throw new NotFoundException('Exam not found in this facility');
    study.reviewState = 'RESOLVED';

    if (action === 'WRONG_EXAM') {
      study.orderId = null;
      // Scanner images go back to the unmatched list; files staff imported stay in the patient's record.
      if (study.source === 'SCANNER') study.patientId = null;
      else study.sharedWithPatient = false;
      return this.repo.save(study);
    }

    if (action === 'EXTRA') {
      await this.claimDocument(first, study.documentId);
      const saved = await this.repo.save(study);
      this.redo.notifyRequester(NOTIFICATION_EVENTS.ORDER_IMAGES_ADDED, first);
      return saved;
    }

    // A redo already asked for (the technician scanned with the first number): these are its images.
    const target =
      (await this.redo.openRedo(first.id)) ??
      (await this.redo.createLinkedExam(first, 'Redone on the machine', true));
    const saved = await this.store(study.clinicId, target, study, {
      ...study,
      studyDescription: study.description,
      orderId: target.id,
      patientId: target.patientId,
      branchId: target.branchId ?? study.branchId,
    }, true);
    this.redo.notifyRequester(NOTIFICATION_EVENTS.ORDER_REDO_IMAGES, target, { firstAccessionNumber: first.accessionNumber });
    return saved;
  }

  /** Puts replaced images back as the exam's images (they were extra, not a redo). The others stay current. */
  async restore(user: any, studyId: string) {
    const study = await this.repo.findOne({ where: { id: studyId } });
    if (!study?.orderId || !study.supersededAt) throw new NotFoundException('Study not found');
    await this.assertExamTeam(user, study.orderId);
    if (await this.redo.isDelivered(study.orderId)) {
      throw new BadRequestException({ code: 'EXAM_ALREADY_SENT', message: 'This exam was already sent to the doctor: its images can no longer change.' });
    }
    const twin = await this.knownStudy(study.clinicId, study.studyInstanceUid);
    if (twin) {
      throw new BadRequestException({ code: 'STUDY_NEWER_VERSION', message: 'A more complete version of these images is already in the exam.' });
    }
    const order = await this.orderRepo.findOne({ where: { id: study.orderId }, relations: ['patient'] });
    study.supersededAt = null;
    study.supersededReason = null;
    const saved = await this.repo.save(study);
    await this.linkToOrder(order!, { ...study, studyDescription: study.description });
    return saved;
  }

  private async assertExamTeam(user: any, orderId: string) {
    const ok =
      (await this.access.canActOnImagingOrder(user, orderId, 'perform')) ||
      (await this.access.canActOnImagingOrder(user, orderId, 'report'));
    if (!ok) throw new ForbiddenException('Imaging permission required');
  }

  async setSharing(user: any, studyId: string, shared: boolean) {
    const study = await this.repo.findOne({ where: { id: studyId } });
    if (!study) throw new NotFoundException('Study not found');
    await this.assertPerform(user, study.clinicId);
    study.sharedWithPatient = !!shared;
    return this.repo.save(study);
  }

  // ─── Patient ─────────────────────────────────────────────────────────────

  /** The patient's own studies: images once the report is signed, or the exam closed without a report (clinic imaging). */
  async listMine(userId: string, actingPatientId?: string) {
    const patients = actingPatientId
      ? [{ id: actingPatientId }]
      : await this.patientRepo.find({ where: { userId }, select: ['id'] });
    if (!patients.length) return [];
    return this.query(
      `s.patient_id = ANY($1::uuid[]) AND ${CURRENT} AND s.shared_with_patient = true
       AND (s.order_id IS NULL OR r.report_status IN ('FINAL', 'ADDENDUM') OR o.status = 'COMPLETED')`,
      [patients.map((p) => p.id)],
    );
  }

  // ─── Share links ─────────────────────────────────────────────────────────

  /** Time-limited link to the images (e.g. for a doctor outside Shiffa). */
  async createPublicLink(user: any, studyId: string, days = 7, facilityId?: string) {
    const study = await this.canShare(user, studyId, facilityId);
    if (!study.documentId) throw new BadRequestException('This study has no images');
    const ttl = Math.min(30, Math.max(1, Math.floor(Number(days) || 7)));
    const token = randomUUID();
    const expiresAt = new Date(Date.now() + ttl * 24 * 3600 * 1000);
    await this.docRepo.update(study.documentId, {
      publicToken: token,
      publicTokenCreatedAt: new Date(),
      publicTokenExpiresAt: expiresAt,
    } as any);
    return { token, expiresAt };
  }

  async revokePublicLink(user: any, studyId: string, facilityId?: string) {
    const study = await this.canShare(user, studyId, facilityId);
    if (study.documentId) {
      await this.docRepo.update(study.documentId, { publicToken: null, publicTokenCreatedAt: null, publicTokenExpiresAt: null } as any);
    }
    return { revoked: true };
  }

  /**
   * Who may make (or revoke) a link: staff first — the facility that holds the
   * images, or a facility that sees the study in the patient's imaging (it ordered
   * the exam, or the report was shared with it) — then the patient, once the
   * images are shared with them and the report is signed. Staff first, so a doctor
   * who is also this patient (own test file, family) keeps the doctor's rights.
   */
  private async canShare(user: any, studyId: string, facilityId?: string) {
    const study = await this.repo.findOne({ where: { id: studyId } });
    if (!study) throw new NotFoundException('Study not found');
    if (await this.staffSees(user, study, facilityId)) return study;
    const own = study.patientId ? await this.access.isOwnPatient(user, study.patientId) : false;
    if (own) {
      if (!study.sharedWithPatient) throw new ForbiddenException('Not shared with you yet');
      if (study.orderId) {
        const [r] = await this.dataSource.query(
          `SELECT report_status FROM radiology_result WHERE order_id = $1 AND parent_result_id IS NULL LIMIT 1`,
          [study.orderId],
        );
        if (!r || !['FINAL', 'ADDENDUM'].includes(r.report_status)) throw new ForbiddenException('Not shared with you yet');
      }
      return study;
    }
    throw new ForbiddenException('Imaging permission required');
  }

  /** Staff of the study's facility, or of a facility that sees it in the patient's imaging (same rule as listForPatient). */
  private async staffSees(user: any, study: ImagingStudyEntity, facilityId?: string): Promise<boolean> {
    const canHandle = async (fid: string) =>
      (await this.access.canActOnImagingFacility(user, fid, 'perform')) ||
      (await this.access.canActOnImagingFacility(user, fid, 'report')) ||
      (await this.access.canManageClinic(user, fid));
    if (UUID_RE.test(study.clinicId || '') && (await canHandle(study.clinicId))) return true;
    if (!UUID_RE.test(facilityId || '') || !study.patientId) return false;
    if (!(await this.access.canAccessClinic(user, facilityId!)) || !(await this.access.canReadPatient(user, study.patientId))) return false;
    const clinicId = await this.access.resolveToClinicId(facilityId!);
    const rows: any[] = await this.dataSource.query(
      `SELECT 1 FROM imaging_study s
       LEFT JOIN ancillary_order o ON o.id = s.order_id
       WHERE s.id = $1 AND (
         s.clinic_id = $2 OR o.clinic_id = $2 OR o.ordering_clinic_id = $2
         OR EXISTS (SELECT 1 FROM radiology_result_share sh WHERE sh.order_id = o.id AND sh.shared_with_clinic_id = $2)
       ) LIMIT 1`,
      [study.id, clinicId],
    );
    return rows.length > 0;
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private async assertPerform(user: any, facilityId: string): Promise<string> {
    if (!UUID_RE.test(facilityId || '')) throw new BadRequestException('Invalid facility');
    const ok =
      (await this.access.canActOnImagingFacility(user, facilityId, 'perform')) ||
      (await this.access.canActOnImagingFacility(user, facilityId, 'report')) ||
      (await this.access.canManageClinic(user, facilityId));
    if (!ok) throw new ForbiddenException('Imaging permission required');
    return this.access.resolveToClinicId(facilityId);
  }

  private async query(where: string, params: any[]) {
    const rows: any[] = await this.dataSource.query(
      `SELECT s.id, s.patient_id AS "patientId", s.clinic_id AS "clinicId", c.name AS "facilityName",
              s.order_id AS "orderId", s.source, s.document_id AS "documentId", s.study_instance_uid AS "studyInstanceUid",
              s.modality, s.body_part AS "bodyPart", s.description, s.study_date AS "studyDate",
              s.series_count AS "seriesCount", s.image_count AS "imageCount", s.shared_with_patient AS "sharedWithPatient",
              s.created_at AS "createdAt", s.superseded_at AS "supersededAt", s.superseded_reason AS "supersededReason",
              s.review_state AS "reviewState",
              (SELECT p.accession_number FROM ancillary_order p WHERE p.id = o.repeat_of_order_id) AS "redoOfNumber",
              (SELECT n.accession_number FROM ancillary_order n WHERE n.repeat_of_order_id = o.id AND n.status = 'COMPLETED'
                ORDER BY n.created_at DESC LIMIT 1) AS "redoneByNumber",
              o.accession_number AS "accessionNumber", o.status AS "orderStatus",
              r.id AS "resultId", r.report_status AS "reportStatus", r.signed_at AS "signedAt",
              (d.public_token IS NOT NULL AND d.public_token_expires_at > now()) AS "hasPublicLink",
              CASE WHEN d.public_token_expires_at > now() THEN d.public_token_expires_at END AS "publicLinkExpiresAt"
       FROM imaging_study s
       JOIN clinic c ON c.id = s.clinic_id
       LEFT JOIN ancillary_order o ON o.id = s.order_id
       LEFT JOIN radiology_result r ON r.order_id = s.order_id AND r.parent_result_id IS NULL
       LEFT JOIN medical_document d ON d.id = s.document_id
       WHERE ${where}
       ORDER BY COALESCE(s.study_date, s.created_at) DESC
       LIMIT 300`,
      params,
    );
    return rows;
  }
}
