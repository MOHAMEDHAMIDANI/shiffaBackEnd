import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'crypto';
import { DataSource, IsNull, Repository } from 'typeorm';
import { ImagingStudyEntity, ImagingStudySource } from './entity/imaging_study.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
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
  ) {}

  // ─── Gateway ─────────────────────────────────────────────────────────────

  /**
   * Records a study received from a facility's gateway. Matched studies are
   * linked to their order (report row + order status); unmatched ones stay
   * on the facility's main branch so staff can open and attach them.
   */
  async recordGatewayStudy(clinicId: string, info: StudyInfo, order: AncillaryOrderEntity | null) {
    if (order) await this.linkToOrder(order, info);
    const branchId = order?.branchId ?? (await this.mainBranchId(clinicId));
    if (!order && info.documentId && branchId) {
      await this.docRepo.update(info.documentId, { branchId });
    }
    return this.upsertStudy(clinicId, {
      ...info,
      source: 'SCANNER',
      patientId: order?.patientId ?? null,
      orderId: order?.id ?? null,
      branchId,
    });
  }

  /** Images of an order received: result row, archive ownership, order status. */
  async linkToOrder(order: AncillaryOrderEntity, info: StudyInfo) {
    let result = await this.resultRepo.findOne({ where: { orderId: order.id, parentResultId: IsNull() } });
    if (!result) result = this.resultRepo.create({ orderId: order.id });
    if (info.studyInstanceUid) result.dicomStudyInstanceUid = info.studyInstanceUid;
    result.studyDate = result.studyDate ?? toDate(info.studyDate) ?? new Date();
    if (info.seriesCount) result.dicomSeriesCount = info.seriesCount;
    if (info.imageCount) result.dicomImageCount = info.imageCount;
    if (info.documentId) result.resultDocumentId = info.documentId;
    await this.resultRepo.save(result);

    if (info.documentId) {
      const patient = order.patient ?? (await this.patientRepo.findOne({ where: { id: order.patientId }, select: ['id', 'userId'] }));
      await this.docRepo.update(info.documentId, {
        ...(order.patientId ? { patientId: order.patientId } : {}),
        ...(patient?.userId ? { userId: patient.userId } : {}),
        ...(order.branchId ? { branchId: order.branchId } : {}),
        ...(order.requesterId ? { uploaderId: order.requesterId } : {}),
      });
    }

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

  private async upsertStudy(
    clinicId: string,
    data: StudyInfo & { source: ImagingStudySource; patientId: string | null; orderId: string | null; branchId: string | null; createdBy?: string | null },
  ) {
    const uid = clip(data.studyInstanceUid, 128);
    let study = uid ? await this.repo.findOne({ where: { clinicId, studyInstanceUid: uid } }) : null;
    if (!study) study = this.repo.create({ clinicId, studyInstanceUid: uid, source: data.source, createdBy: data.createdBy ?? null });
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
      `s.patient_id = $1 AND (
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
      await this.linkToOrder(order, { ...study, studyDate: study.studyDate, studyDescription: study.description });
      study.orderId = order.id;
      study.patientId = order.patientId;
      study.branchId = order.branchId ?? study.branchId;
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
      await this.linkToOrder(order, dto);
    } else if (!doc.patientId) {
      const patient = await this.patientRepo.findOne({ where: { id: dto.patientId }, select: ['id', 'userId'] });
      await this.docRepo.update(doc.id, { patientId: dto.patientId, ...(patient?.userId ? { userId: patient.userId } : {}) });
    }

    const source: ImagingStudySource = dto.source === 'DEVICE' ? 'DEVICE' : 'UPLOAD';
    const study = await this.upsertStudy(clinicId, {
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
      `s.patient_id = ANY($1::uuid[]) AND s.shared_with_patient = true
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
              s.created_at AS "createdAt",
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
