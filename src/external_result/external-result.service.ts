import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Readable } from 'stream';
import * as crypto from 'crypto';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { MedicalDocumentService } from 'src/medical_document/medical_document.service';
import { OtpService } from 'src/otp/otp.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { phoneKey } from 'src/common/utils/patient-match';
import {
  ancillary_order_status,
  ancillary_order_type,
  notification_category,
  NotificationChannel,
  security_level,
  uploader_type,
} from 'src/common/enum/all.enum';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { ExternalResultOtpEntity, ExternalResultSubmissionEntity } from './external-result.entity';
import { links } from 'src/notification/notification-links';

const MAX_FILES = 10;
const MAX_REPORT_BYTES = 20 * 1024 * 1024;
const MAX_IMAGES_BYTES = 150 * 1024 * 1024; // all DICOM / zip files together
export const MAX_FILE_BYTES = MAX_IMAGES_BYTES;
/** The report: a PDF, or a photo of the paper result. */
const REPORT_EXT = ['pdf', 'jpg', 'jpeg', 'png'];
/** Radiology images: DICOM files, or the CD / USB export as a .zip. */
const IMAGE_EXT = ['dcm', 'dicom', 'zip'];
const DEPOSIT_DAYS = 90;
const CORRECTION_HOURS = 24;
const OTP_MINUTES = 10;

const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

export interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * Phase C — result return for paper orders.
 * The QR printed on a signed paper order (lab / radiology) opens the public
 * verification page; a facility outside Shiffa proves its phone with an SMS
 * code and deposits the result (PDF / photos). It reaches the prescriber and
 * the patient marked "external, not verified"; the prescriber can mark it
 * reviewed. The patient can also add the paper result themselves.
 */
@Injectable()
export class ExternalResultService {
  private readonly logger = new Logger(ExternalResultService.name);

  constructor(
    @InjectRepository(ExternalResultSubmissionEntity) private readonly subs: Repository<ExternalResultSubmissionEntity>,
    @InjectRepository(ExternalResultOtpEntity) private readonly otps: Repository<ExternalResultOtpEntity>,
    @InjectRepository(AncillaryOrderEntity) private readonly orders: Repository<AncillaryOrderEntity>,
    @InjectRepository(PatientEntity) private readonly patients: Repository<PatientEntity>,
    private readonly documents: MedicalDocumentService,
    private readonly otp: OtpService,
    private readonly access: PatientAccessService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
  ) {}

  // ─── Public (facility outside Shiffa) ─────────────────────────────────────

  /**
   * Only a random token opens the deposit, never the accession number: the signed order's
   * verification token, or the paper-order token every EXTERNAL order gets at creation.
   */
  private async orderByToken(token: string): Promise<AncillaryOrderEntity> {
    if (!/^[0-9a-zA-Z-]{16,80}$/.test(token ?? '')) throw new NotFoundException('Request not found');
    const order = await this.orders.findOne({ where: [{ qrToken: token }, { externalQrToken: token }] });
    if (!order || ![ancillary_order_type.LAB, ancillary_order_type.RADIOLOGY].includes(order.type)) {
      throw new NotFoundException('Request not found');
    }
    return order;
  }

  private ageDays(order: AncillaryOrderEntity) {
    return (Date.now() - new Date(order.createdAt).getTime()) / 86_400_000;
  }

  /**
   * Can a result still be deposited? Open while nobody on Shiffa started the
   * order (or it was given on paper), within 90 days; after a deposit, the
   * same phone may correct it for 24 h.
   */
  private async depositState(order: AncillaryOrderEntity, phoneHash?: string) {
    if (this.ageDays(order) > DEPOSIT_DAYS) return { open: false, reason: 'EXPIRED' as const };
    const last = await this.subs.findOne({ where: { orderId: order.id, source: 'FACILITY' }, order: { createdAt: 'DESC' } });
    if (last) {
      const fresh = Date.now() - new Date(last.createdAt).getTime() < CORRECTION_HOURS * 3_600_000;
      // Correction only by the same facility (same phone given both times).
      if (fresh && phoneHash && last.phoneHash === phoneHash) return { open: true, correction: true, last };
      return { open: false, reason: 'DEPOSITED' as const };
    }
    if ([ancillary_order_status.SUBMITTED, ancillary_order_status.SCHEDULED].includes(order.status)) return { open: true };
    return { open: false, reason: 'IN_SHIFFA' as const };
  }

  /** What the public page shows: no personal data beyond initials and birth year. */
  async publicSummary(token: string) {
    const order = await this.orderByToken(token);
    const patient = await this.patients.findOne({ where: { id: order.patientId } });
    const [meta] = await this.dataSource.query(
      `SELECT u."firstName", u."lastName", ld."requestedTests" AS tests, rd.modality, rd.body_region AS "bodyRegion"
         FROM ancillary_order o
         LEFT JOIN "user" u ON u.id = o.requester_id
         LEFT JOIN lab_order_detail ld ON ld.order_id = o.id
         LEFT JOIN radiology_order_detail rd ON rd.order_id = o.id
        WHERE o.id = $1`,
      [order.id],
    );
    const state = await this.depositState(order);
    const initial = (s?: string | null) => (s ? `${s.trim().charAt(0).toUpperCase()}.` : '');
    return {
      type: order.type,
      accessionNumber: order.accessionNumber,
      createdAt: order.createdAt,
      patient: patient
        ? {
            initials: `${initial(patient.lastName)} ${initial(patient.firstName)}`.trim(),
            birthYear: patient.dateOfBirth ? new Date(patient.dateOfBirth).getFullYear() : null,
          }
        : null,
      prescriber: meta?.firstName ? `Dr ${meta.firstName} ${meta.lastName ?? ''}`.trim() : null,
      requested:
        order.type === ancillary_order_type.LAB
          ? (meta?.tests ?? []).map((t: any) => t?.testName ?? t?.name ?? String(t))
          : [[meta?.modality, meta?.bodyRegion].filter(Boolean).join(' · ')].filter(Boolean),
      deposit: { open: state.open, reason: (state as any).reason ?? null, correction: !!(state as any).correction },
    };
  }

  /**
   * Lab: the report only (PDF, or a photo of the paper result).
   * Radiology: the report, plus the images if the center gives them (DICOM .dcm, or the CD
   * export as .zip). Images alone are refused: the doctor needs the radiologist's report.
   */
  private checkFiles(files: UploadedFileLike[], type: ancillary_order_type) {
    const radiology = type === ancillary_order_type.RADIOLOGY;
    if (!files?.length) throw new BadRequestException(radiology ? 'Add the report (PDF or photo), and the images if you have them' : 'Add the result (PDF or photo)');
    if (files.length > MAX_FILES) throw new BadRequestException(`At most ${MAX_FILES} files`);
    let reports = 0;
    let imageBytes = 0;
    for (const f of files) {
      const ext = (f.originalname.split('.').pop() ?? '').toLowerCase();
      const head = f.buffer.subarray(0, 8);
      if (REPORT_EXT.includes(ext)) {
        if (f.size > MAX_REPORT_BYTES) throw new BadRequestException('Each PDF or photo must be under 20 MB');
        // Check the real content, not the name.
        const isPdf = head.subarray(0, 4).toString() === '%PDF';
        const isJpg = head[0] === 0xff && head[1] === 0xd8;
        const isPng = head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        if (!(isPdf || isJpg || isPng)) throw new BadRequestException('The file content is not a PDF or an image');
        reports++;
        continue;
      }
      if (radiology && IMAGE_EXT.includes(ext)) {
        const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
        const isDicom = f.buffer.length > 132 && f.buffer.subarray(128, 132).toString() === 'DICM';
        if (ext === 'zip' ? !isZip : !isDicom) throw new BadRequestException('The file content is not DICOM images');
        imageBytes += f.size;
        if (imageBytes > MAX_IMAGES_BYTES) throw new BadRequestException('The images must be under 150 MB in total');
        continue;
      }
      throw new BadRequestException(radiology ? 'Only PDF, JPG, PNG, DICOM (.dcm) or a .zip of the images' : 'Only PDF, JPG or PNG files');
    }
    if (!reports) throw new BadRequestException('Add the report (PDF or photo) with the images');
  }

  private async storeFiles(order: AncillaryOrderEntity, files: UploadedFileLike[], uploaderId: string | null, source: 'FACILITY' | 'PATIENT', title: string) {
    const ids: string[] = [];
    for (const f of files) {
      const ext = (f.originalname.split('.').pop() ?? 'pdf').toLowerCase();
      const doc = await this.documents
        .uploadFileStreamed(Readable.from(f.buffer), f.size, ext, {
          patientId: order.patientId,
          uploaderId: uploaderId ?? (order.requesterId as string),
          uploaderType:
            source === 'PATIENT'
              ? uploader_type.PATIENT
              : order.type === ancillary_order_type.LAB
                ? uploader_type.LAB
                : uploader_type.CLINIC,
          documentType: order.type === ancillary_order_type.LAB ? 'lab_report' : IMAGE_EXT.includes(ext) ? 'DICOM_ARCHIVE' : 'imaging',
          title,
          description: `${order.accessionNumber} · résultat externe non vérifié`,
          securityLevel: security_level.PRIVATE,
          documentDate: new Date().toISOString(),
          tags: ['external_result', source === 'PATIENT' ? 'patient_upload' : 'facility_upload', ...(IMAGE_EXT.includes(ext) ? ['dicom'] : [])],
        })
        .catch(async (e: any) => {
          // Same file deposited again: reuse the stored document.
          const m = /ID: ([0-9a-f-]{36})/i.exec(e?.message ?? '');
          if (e?.status === 409 && m) return { id: m[1] } as any;
          throw e;
        });
      ids.push(doc.id);
    }
    return ids;
  }

  /** The facility deposits the result (no account, no code: the QR on the paper order is the key). */
  async deposit(
    token: string,
    body: { phone?: string; facilityName: string; wilaya?: string; note?: string },
    files: UploadedFileLike[],
    ip?: string,
  ) {
    const order = await this.orderByToken(token);
    if (!body.facilityName?.trim()) throw new BadRequestException('Give the name of your facility');
    this.checkFiles(files, order.type);
    const key = body.phone ? phoneKey(body.phone) : '';
    if (body.phone && key.length !== 9) throw new BadRequestException('Give a valid Algerian phone number');
    const phoneHash = key ? sha(`${order.id}:${key}`) : null;
    // Per-order limit on top of the per-IP throttle.
    const [{ n }] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM external_result_submission
        WHERE order_id = $1 AND source = 'FACILITY' AND created_at > now() - interval '10 minutes'`,
      [order.id],
    );
    if (n >= 3) throw new HttpException('Too many deposits for this request, try again later', HttpStatus.TOO_MANY_REQUESTS);
    const state = await this.depositState(order, phoneHash);
    if (!state.open) throw new GoneException('This request no longer accepts results');

    const docIds = await this.storeFiles(order, files, null, 'FACILITY', `Résultat externe · ${body.facilityName.trim().slice(0, 80)}`);
    const sub = await this.subs.save(
      this.subs.create({
        orderId: order.id,
        source: 'FACILITY',
        facilityName: body.facilityName.trim().slice(0, 200),
        facilityWilaya: body.wilaya?.trim().slice(0, 60) || null,
        phoneHash,
        phone: key ? `0${key}` : null,
        documentIds: docIds,
        note: body.note?.trim().slice(0, 2000) || null,
        status: (state as any).correction ? 'CORRECTED' : 'SUBMITTED',
        version: (state as any).last ? (state as any).last.version + 1 : 1,
        ipHash: ip ? sha(ip) : null,
      }),
    );
    await this.markResultReady(order, sub);
    this.logger.log(`External result deposited for ${order.accessionNumber} (${sub.status})`);
    return { ok: true, status: sub.status };
  }

  /** The patient (or a family member with MANAGE) adds the paper result. */
  async patientDeposit(patientId: string, userId: string, orderId: string, files: UploadedFileLike[], note?: string) {
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order || order.patientId !== patientId || ![ancillary_order_type.LAB, ancillary_order_type.RADIOLOGY].includes(order.type)) {
      throw new NotFoundException('Request not found');
    }
    if ([ancillary_order_status.CANCELLED, ancillary_order_status.REJECTED].includes(order.status)) {
      throw new BadRequestException('This request was cancelled');
    }
    this.checkFiles(files, order.type);
    const docIds = await this.storeFiles(order, files, userId, 'PATIENT', 'Résultat ajouté par le patient');
    const sub = await this.subs.save(
      this.subs.create({ orderId: order.id, source: 'PATIENT', submittedByUserId: userId, documentIds: docIds, note: note?.trim().slice(0, 2000) || null }),
    );
    await this.markResultReady(order, sub);
    return { ok: true };
  }

  /**
   * The order now has a (non-verified) result: status RESULT_READY when it
   * was still waiting, and the prescriber + patient are told.
   */
  private async markResultReady(order: AncillaryOrderEntity, sub: ExternalResultSubmissionEntity) {
    if ([ancillary_order_status.SUBMITTED, ancillary_order_status.SCHEDULED].includes(order.status)) {
      // Not run in a Shiffa facility: no RECEIVED / IN_PROGRESS steps to walk through.
      await this.orders.update(order.id, { status: ancillary_order_status.RESULT_READY } as any);
    }
    const who = sub.source === 'PATIENT' ? 'le patient' : sub.facilityName ?? 'un établissement externe';
    if (order.requesterId) {
      this.events.emit(NOTIFICATION_EVENTS.ORDER_RESULT_READY, {
        eventName: NOTIFICATION_EVENTS.ORDER_RESULT_READY,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        recipientIds: [order.requesterId],
        channels: [NotificationChannel.IN_APP],
        context: { orderDescription: `Résultat externe (non vérifié) déposé par ${who} : ${order.accessionNumber}` },
        data: { orderId: order.id, external: true },
      });
    }
    if (sub.source === 'FACILITY') {
      const recipientIds = await patientNotificationRecipients(this.dataSource, order.patientId);
      if (recipientIds.length) {
        this.events.emit('notification.dispatch', {
          type: 'external.result.deposited',
          category: notification_category.ORDER_RESULT_READY,
          recipientIds,
          title: 'Un résultat a été déposé',
          message: `${who} · ${order.accessionNumber}`,
          data: { orderId: order.id, link: links.patientOrder(order.type, order.id) },
          channels: [NotificationChannel.IN_APP],
        });
      }
    }
  }

  // ─── Readers (doctor, clinic, patient) ────────────────────────────────────

  async listForReader(user: any, orderId: string) {
    if (!(await this.access.canAccessOrder(user, orderId, 'read'))) throw new ForbiddenException('No access to this request');
    return this.list(orderId);
  }

  async list(orderId: string) {
    const rows = await this.subs.find({ where: { orderId }, order: { createdAt: 'DESC' } });
    // Kind of each file (report PDF / photo, or DICOM images) so the viewer opens it right.
    const ids = [...new Set(rows.flatMap((r) => r.documentIds ?? []))];
    const kinds = new Map<string, { fileExtension: string; documentType: string }>();
    if (ids.length) {
      const docs: Array<{ id: string; fileExtension: string; documentType: string }> = await this.dataSource.query(
        `SELECT id, "fileExtension", "documentType" FROM medical_document WHERE id = ANY($1::uuid[])`,
        [ids],
      );
      for (const d of docs) kinds.set(d.id, { fileExtension: d.fileExtension, documentType: d.documentType });
    }
    return rows.map((s) => ({
      files: (s.documentIds ?? []).map((id) => ({
        id,
        ...(kinds.get(id) ?? { fileExtension: null, documentType: null }),
        isDicom: kinds.get(id)?.documentType === 'DICOM_ARCHIVE',
      })),
      id: s.id,
      source: s.source,
      facilityName: s.facilityName,
      facilityWilaya: s.facilityWilaya,
      phone: s.phone,
      documentIds: s.documentIds,
      note: s.note,
      status: s.status,
      version: s.version,
      reviewedAt: s.reviewedAt,
      createdAt: s.createdAt,
    }));
  }

  /** The prescriber (or a clinician of the patient) marks the external result as reviewed. Not a signature. */
  async review(user: any, orderId: string, submissionId: string) {
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Request not found');
    const ok = order.requesterId === user.sub || (await this.access.canClinicalPatient(user, order.patientId));
    if (!ok) throw new ForbiddenException('Only the prescriber can mark it reviewed');
    const sub = await this.subs.findOne({ where: { id: submissionId, orderId } });
    if (!sub) throw new NotFoundException('Result not found');
    sub.status = 'REVIEWED';
    sub.reviewedBy = user.sub;
    sub.reviewedAt = new Date();
    await this.subs.save(sub);
    return { ok: true };
  }
}
