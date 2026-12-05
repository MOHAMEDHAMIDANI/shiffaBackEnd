import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { In, IsNull, LessThan, Repository } from 'typeorm';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { RadiologyOrderDetailEntity } from 'src/orders/entity/radiology_order_detail.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { ImagingStudyService } from 'src/imaging_study/imaging-study.service';
import { DicomAgentCommandEntity } from './entity/dicom_agent_command.entity';
import {
  ancillary_order_status,
  ancillary_order_type,
  dicom_agent_command_status,
  dicom_agent_command_type,
  mwl_sync_status,
  notification_category,
  NotificationChannel,
  radiology_modality,
} from 'src/common/enum/all.enum';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Heartbeat younger than this = ONLINE; older than OFFLINE_AFTER_MIN = OFFLINE. */
const ONLINE_WITHIN_MIN = 2;
const OFFLINE_AFTER_MIN = 15;
const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000;
const COMMAND_TTL_MS = 24 * 60 * 60 * 1000;
/** Files of the on-site agent bundle served to installers and UPDATE commands. */
export const AGENT_BUNDLE_FILES = [
  'agent.js',
  'local-app.js',
  'lab-analyzers.js',
  'package.json',
  'package-lock.json',
  'Dockerfile',
  'docker-compose.yml',
  'orthanc.json',
] as const;

export type AgentLiveStatus =
  | 'NOT_INSTALLED'
  | 'WAITING_ACTIVATION'
  | 'ONLINE'
  | 'DEGRADED'
  | 'PAUSED'
  | 'OFFLINE';

export interface AgentHeartbeatBody {
  version?: string;
  bootAt?: string;
  orthancOk?: boolean;
  orthancVersion?: string | null;
  /** false when the local Orthanc has no worklist REST API (image too old). */
  worklistApi?: boolean | null;
  lanIps?: string[];
  aeTitle?: string;
  dicomPort?: number;
  queueDepth?: number;
  lastStudyAt?: string | null;
  diskFreeGb?: number | null;
  paused?: boolean;
  runtime?: string;
  acks?: Array<{
    id: string;
    status: 'DONE' | 'FAILED';
    result?: Record<string, any>;
  }>;
}

/** radiology_modality -> DICOM Modality (0008,0060) code. */
const DICOM_MODALITY: Record<string, string> = {
  [radiology_modality.XRAY]: 'CR',
  [radiology_modality.CT]: 'CT',
  [radiology_modality.MRI]: 'MR',
  [radiology_modality.ULTRASOUND]: 'US',
  [radiology_modality.MAMMOGRAPHY]: 'MG',
  [radiology_modality.PET]: 'PT',
  [radiology_modality.NUCLEAR]: 'NM',
  [radiology_modality.FLUOROSCOPY]: 'RF',
  [radiology_modality.DEXA]: 'DX',
  [radiology_modality.OTHER]: 'OT',
};

@Injectable()
export class DicomAgentService {
  private readonly logger = new Logger(DicomAgentService.name);

  constructor(
    @InjectRepository(AncillaryOrderEntity)
    private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(RadiologyResultEntity)
    private readonly resultRepo: Repository<RadiologyResultEntity>,
    @InjectRepository(RadiologyOrderDetailEntity)
    private readonly detailRepo: Repository<RadiologyOrderDetailEntity>,
    @InjectRepository(ClinicEntity)
    private readonly clinicRepo: Repository<ClinicEntity>,
    @InjectRepository(MedicalDocumentEntity)
    private readonly docRepo: Repository<MedicalDocumentEntity>,
    @InjectRepository(DicomAgentCommandEntity)
    private readonly commandRepo: Repository<DicomAgentCommandEntity>,
    private readonly eventEmitter: EventEmitter2,
    private readonly imagingStudies: ImagingStudyService,
  ) {}

  // ─────────────────────────────────────────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────────────────────────────────────────

  private static sha256(v: string): string {
    return crypto.createHash('sha256').update(v).digest('hex');
  }

  private static safeEqual(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  }

  /**
   * Atomically merges keys into clinic.facility_config (jsonb ||). Avoids the
   * read-modify-write race of spreading a stale copy. A null value removes the key.
   */
  private async patchFacilityConfig(
    clinicId: string,
    patch: Record<string, any>,
  ): Promise<void> {
    const removeKeys = Object.keys(patch).filter((k) => patch[k] === null);
    const setValues = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== null),
    );
    await this.clinicRepo.query(
      `UPDATE clinic
         SET facility_config = (COALESCE(facility_config, '{}'::jsonb) || $2::jsonb) - $3::text[]
       WHERE id = $1`,
      [clinicId, JSON.stringify(setValues), removeKeys],
    );
  }

  private async getClinicOrFail(clinicId: string): Promise<ClinicEntity> {
    if (!UUID_RE.test(clinicId || '')) {
      throw new UnauthorizedException('Unknown facility');
    }
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    if (!clinic) throw new UnauthorizedException('Unknown facility');
    return clinic;
  }

  defaultAeTitle(clinicId: string): string {
    // AE titles are max 16 chars, upper-case letters/digits/underscore.
    return `SHIFFA_${clinicId.replace(/-/g, '').slice(0, 9).toUpperCase()}`;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // AUTHENTICATION (per-facility secret, two-phase rotation)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Verifies the agent secret. During a rotation both the current and the
   * pending secret are accepted; the first request signed with the pending
   * secret promotes it and closes the rotation.
   */
  async verifyAgentSecret(
    clinicId: string,
    providedSecret: string,
  ): Promise<ClinicEntity> {
    const clinic = await this.getClinicOrFail(clinicId);
    const cfg = clinic.facilityConfig ?? {};
    // Only SHA-256 hashes of the secrets are stored: facility_config is
    // returned by several clinic endpoints, a leaked hash is useless.
    const currentHash: string | undefined = cfg.dicomSecretHash;
    const pendingHash: string | undefined = cfg.dicomPendingSecretHash;
    const providedHash = DicomAgentService.sha256(providedSecret || '');

    if (currentHash && DicomAgentService.safeEqual(currentHash, providedHash)) return clinic;

    if (pendingHash && DicomAgentService.safeEqual(pendingHash, providedHash)) {
      // Second phase of a rotation: the agent now signs with the new secret.
      await this.patchFacilityConfig(clinic.id, {
        dicomSecretHash: pendingHash,
        dicomPendingSecretHash: null,
        dicomSecretRotatedAt: new Date().toISOString(),
      });
      await this.commandRepo.update(
        {
          clinicId: clinic.id,
          type: dicom_agent_command_type.ROTATE_SECRET,
          status: In([
            dicom_agent_command_status.PENDING,
            dicom_agent_command_status.SENT,
          ]),
        },
        {
          status: dicom_agent_command_status.DONE,
          completedAt: new Date(),
          payload: null, // never keep a secret in the command log
        },
      );
      this.logger.log(`Agent secret rotated for clinic ${clinic.id}`);
      clinic.facilityConfig = { ...cfg, dicomSecretHash: pendingHash, dicomPendingSecretHash: undefined };
      return clinic;
    }

    throw new UnauthorizedException('Invalid agent credentials');
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PROVISIONING
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * One-time activation code for installing (or re-installing) the gateway.
   * Only its hash is stored, it expires after 24 h, and generating it does NOT
   * touch the live secret, so a running agent keeps working.
   */
  async generateActivationCode(
    clinicId: string,
  ): Promise<{ activationCode: string; expiresAt: string }> {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    if (!clinic) throw new NotFoundException('Facility not found');

    // 4 groups of 4 chars, no ambiguous characters (0/O, 1/I)
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const raw = Array.from(crypto.randomBytes(16))
      .map((b) => alphabet[b % alphabet.length])
      .join('');
    const activationCode = raw.match(/.{4}/g)!.join('-');
    const expiresAt = new Date(Date.now() + ACTIVATION_TTL_MS).toISOString();

    await this.patchFacilityConfig(clinicId, {
      activationCodeHash: DicomAgentService.sha256(activationCode),
      activationCodeExpiresAt: expiresAt,
    });
    this.logger.log(`Activation code generated for clinic ${clinicId}`);
    return { activationCode, expiresAt };
  }

  /**
   * Called by the agent on first boot. Exchanges the activation code for the
   * facility's permanent credentials. A new secret is minted here, so a
   * re-install invalidates any previous gateway.
   */
  async bootstrapAgent(
    activationCode: string,
    companions: Array<{ clinicId?: string; webhookSecret?: string }> = [],
  ): Promise<{
    clinicId: string;
    clinicName: string | null;
    webhookSecret: string;
    aeTitle: string;
    orthancPort: number;
  }> {
    const code = String(activationCode || '')
      .trim()
      .toUpperCase();
    if (!code) throw new UnauthorizedException('Activation code required');
    const hash = DicomAgentService.sha256(code);

    const clinic = await this.clinicRepo
      .createQueryBuilder('c')
      .where("c.facility_config->>'activationCodeHash' = :hash", { hash })
      .getOne();
    const exp = clinic?.facilityConfig?.activationCodeExpiresAt;
    if (!clinic || !exp || new Date(exp).getTime() < Date.now()) {
      throw new UnauthorizedException(
        'Invalid, expired or already-used activation code',
      );
    }

    // One gateway PC can serve several facilities, but they share its worklist
    // (any device on site sees every patient in it): only facilities of the
    // same owner may share a gateway. Companions = the facilities the PC already
    // serves, proven by their own secrets; stale ones are ignored.
    const others: string[] = [];
    for (const c of (Array.isArray(companions) ? companions : []).slice(0, 20)) {
      if (!c?.clinicId || !UUID_RE.test(c.clinicId) || c.clinicId === clinic.id) continue;
      try {
        await this.verifyAgentSecret(c.clinicId, String(c.webhookSecret || ''));
        others.push(c.clinicId);
      } catch {
        /* no longer connected: the gateway drops it itself */
      }
    }
    if (others.length && !(await this.shareOwner(clinic.id, others))) {
      throw new ForbiddenException({
        message: 'This gateway already serves a facility of another owner. Disconnect it there first.',
        code: 'GATEWAY_OTHER_OWNER',
      });
    }

    const webhookSecret = crypto.randomBytes(32).toString('hex');
    const aeTitle =
      clinic.facilityConfig?.dicomAeTitle ?? this.defaultAeTitle(clinic.id);

    await this.patchFacilityConfig(clinic.id, {
      activationCodeHash: null,
      activationCodeExpiresAt: null,
      dicomSecretHash: DicomAgentService.sha256(webhookSecret),
      dicomPendingSecretHash: null,
      dicomAeTitle: aeTitle,
      agentStatus: 'ACTIVE',
      agentDesiredState: clinic.facilityConfig?.agentDesiredState ?? 'ACTIVE',
      agentInstalledAt: new Date().toISOString(),
      agentLastHeartbeatAt: new Date().toISOString(),
      agentOfflineNotifiedAt: null,
    });

    this.logger.log(`Agent bootstrapped for clinic ${clinic.id}`);
    return { clinicId: clinic.id, clinicName: clinic.name ?? null, webhookSecret, aeTitle, orthancPort: 4242 };
  }

  /** Users who own a facility (directly or through its parent). */
  private async ownersOf(clinicIds: string[]): Promise<Map<string, Set<string>>> {
    const rows: Array<{ clinic_id: string; user_id: string }> = await this.docRepo.query(
      `SELECT c.id AS clinic_id, co.user_id
         FROM clinic c
         LEFT JOIN clinic p ON p.id = c.parent_clinic_id
         JOIN clinic_owner co ON co.id IN (c.owner_id, p.owner_id)
        WHERE c.id = ANY($1::uuid[]) AND co.user_id IS NOT NULL
       UNION
       SELECT c.id AS clinic_id, fo.user_id
         FROM clinic c
         LEFT JOIN clinic p ON p.id = c.parent_clinic_id
         JOIN facility_ownership fo ON fo.is_active AND fo.clinic_id IN (c.id, p.id)
        WHERE c.id = ANY($1::uuid[])`,
      [clinicIds],
    );
    const map = new Map<string, Set<string>>();
    for (const r of rows) {
      if (!map.has(r.clinic_id)) map.set(r.clinic_id, new Set());
      map.get(r.clinic_id)!.add(String(r.user_id));
    }
    return map;
  }

  /** True when every facility in `others` shares at least one owner with `clinicId`. */
  private async shareOwner(clinicId: string, others: string[]): Promise<boolean> {
    const owners = await this.ownersOf([clinicId, ...others]);
    const mine = owners.get(clinicId);
    if (!mine?.size) return false;
    return others.every((o) => [...(owners.get(o) ?? [])].some((u) => mine.has(u)));
  }

  // ─────────────────────────────────────────────────────────────────────────
  // WORKLIST (MWL)
  // ─────────────────────────────────────────────────────────────────────────

  private static dicomDate(d: Date | string | null | undefined): string {
    if (!d) return '';
    const dt = new Date(d);
    if (isNaN(dt.getTime())) return '';
    return `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  private static dicomTime(d: Date | string | null | undefined): string {
    const dt = d ? new Date(d) : new Date();
    if (isNaN(dt.getTime())) return '';
    return `${String(dt.getHours()).padStart(2, '0')}${String(dt.getMinutes()).padStart(2, '0')}00`;
  }

  /** DICOM PN: FAMILY^GIVEN, no carets inside components, max 64 chars. */
  private static personName(last?: string | null, first?: string | null): string {
    const clean = (s?: string | null) =>
      (s ?? '').replace(/[\^\\=]/g, ' ').trim();
    return `${clean(last)}^${clean(first)}`.slice(0, 64);
  }

  private static lo(v?: string | null, max = 64): string {
    return (v ?? '').replace(/\\/g, '/').trim().slice(0, max);
  }

  /**
   * Facilities a gateway serves: the one it is paired to and its family (a facility and its
   * departments share one gateway PC on site). Each study is matched to its own order by
   * accession number, so the right center gets it.
   */
  private async familyOf(clinicId: string): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.docRepo.query(
      `SELECT f.id FROM clinic f
        WHERE COALESCE(f.parent_clinic_id, f.id) = (SELECT COALESCE(x.parent_clinic_id, x.id) FROM clinic x WHERE x.id = $1)
          AND f.facility_type::text IN ('RADIOLOGY', 'HOSPITAL', 'CLINIC')`,
      [clinicId],
    );
    const ids = rows.map((r) => r.id);
    return ids.includes(clinicId) ? ids : [clinicId, ...ids];
  }

  /**
   * What the gateway must do now: create worklist entries for checked-in
   * patients and delete entries of orders that were cancelled or finished.
   * The DICOM payload is built here so the on-site agent stays simple and
   * the mapping can be fixed without touching every installed gateway.
   */
  async getPendingWork(clinicId: string): Promise<{
    paused: boolean;
    create: Array<{ orderId: string; accessionNumber: string; tags: Record<string, any> }>;
    remove: Array<{ orderId: string; worklistId: string | null; accessionNumber: string }>;
  }> {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    const paused = clinic?.facilityConfig?.agentDesiredState === 'PAUSED';
    if (paused) return { paused, create: [], remove: [] };

    const family = await this.familyOf(clinicId);
    const toCreate = await this.orderRepo
      .createQueryBuilder('o')
      .leftJoinAndSelect('o.patient', 'patient')
      .leftJoinAndSelect('o.requester', 'requester')
      .where('o.type = :type', { type: ancillary_order_type.RADIOLOGY })
      .andWhere(
        '(o.destination_clinic_id IN (:...fam) OR (o.destination_clinic_id IS NULL AND o.clinic_id IN (:...fam)))',
        { fam: family },
      )
      .andWhere('o.status IN (:...statuses)', {
        statuses: [
          ancillary_order_status.RECEIVED,
          ancillary_order_status.IN_PROGRESS,
        ],
      })
      .andWhere(
        `(o.mwl_sync_status = 'PENDING'
          OR (o.mwl_sync_status = 'FAILED' AND o.mwl_retry_count < 10
              AND (o.last_mwl_sync_at IS NULL OR o.last_mwl_sync_at < now() - interval '1 minute')))`,
      )
      .orderBy('o.createdAt', 'ASC') // property name: with joins + take TypeORM cannot map a column name
      .take(50)
      .getMany();

    const details = toCreate.length
      ? await this.detailRepo.find({
          where: { orderId: In(toCreate.map((o) => o.id)) },
        })
      : [];
    const detailByOrder = new Map(details.map((d) => [d.orderId, d]));

    const create = toCreate.map((o) => {
      const d = detailByOrder.get(o.id);
      const p: any = o.patient ?? {};
      const modality = DICOM_MODALITY[d?.modality ?? ''] ?? 'OT';
      const description = DicomAgentService.lo(
        [d?.modality, d?.bodyRegion, d?.laterality && d.laterality !== 'NA' ? d.laterality : null, d?.contrastRequired ? 'contrast' : null]
          .filter(Boolean)
          .join(' '),
      );
      const referring = o.externalReferringDoctorName
        ? DicomAgentService.personName(o.externalReferringDoctorName, '')
        : o.destinationMode === 'SHIFFA_RADIOLOGY' && o.requester
          ? DicomAgentService.personName(
              (o.requester as any).lastName,
              (o.requester as any).firstName,
            )
          : '';
      const when = o.scheduledFor ?? new Date();
      const sex =
        p.gender === 'MALE' ? 'M' : p.gender === 'FEMALE' ? 'F' : 'O';

      return {
        orderId: o.id,
        accessionNumber: o.accessionNumber,
        tags: {
          SpecificCharacterSet: 'ISO_IR 192', // UTF-8 (Arabic / French names)
          PatientName: DicomAgentService.personName(p.lastName, p.firstName),
          PatientID: DicomAgentService.lo(p.id, 64),
          PatientBirthDate: DicomAgentService.dicomDate(p.dateOfBirth),
          PatientSex: sex,
          AccessionNumber: o.accessionNumber,
          ReferringPhysicianName: referring,
          RequestedProcedureID: o.accessionNumber,
          RequestedProcedureDescription: description,
          RequestedProcedurePriority:
            o.priority && o.priority !== 'ROUTINE' ? 'HIGH' : 'ROUTINE',
          ScheduledProcedureStepSequence: [
            {
              Modality: modality,
              // ScheduledStationAETitle is left empty on purpose: it must be the
              // *scanner's* AE title, and an entry with a wrong one is hidden by
              // scanners that filter on their own station.
              ScheduledProcedureStepStartDate: DicomAgentService.dicomDate(when),
              ScheduledProcedureStepStartTime: DicomAgentService.dicomTime(when),
              ScheduledProcedureStepDescription: description,
              ScheduledProcedureStepID: o.accessionNumber,
            },
          ],
        },
      };
    });

    const toRemove = await this.orderRepo.find({
      where: [
        { destinationClinicId: In(family), mwlSyncStatus: mwl_sync_status.REMOVE_PENDING },
        { clinicId: In(family), destinationClinicId: IsNull(), mwlSyncStatus: mwl_sync_status.REMOVE_PENDING },
      ],
      select: ['id', 'mwlWorklistId', 'accessionNumber'],
      take: 50,
    });
    const remove = toRemove.map((o) => ({
      orderId: o.id,
      worklistId: o.mwlWorklistId,
      accessionNumber: o.accessionNumber,
    }));

    return { paused, create, remove };
  }

  /** Agent reports the outcome of a worklist create/delete. */
  async markMwlResult(
    clinicId: string,
    body: {
      orderId: string;
      success: boolean;
      action?: 'CREATE' | 'REMOVE';
      worklistId?: string | null;
      error?: string;
    },
  ): Promise<void> {
    if (!UUID_RE.test(body?.orderId || '')) {
      throw new BadRequestException('orderId is required');
    }
    const family = await this.familyOf(clinicId);
    const order = await this.orderRepo.findOne({
      where: [
        { id: body.orderId, destinationClinicId: In(family) },
        { id: body.orderId, clinicId: In(family), destinationClinicId: IsNull() },
      ],
    });
    if (!order) return;

    if (body.action === 'REMOVE') {
      await this.orderRepo.update(order.id, {
        mwlSyncStatus: body.success ? mwl_sync_status.REMOVED : mwl_sync_status.REMOVE_PENDING,
        lastMwlSyncAt: new Date(),
        ...(body.success ? { mwlWorklistId: null } : {}),
      });
      return;
    }

    if (body.success) {
      await this.orderRepo.update(order.id, {
        mwlSyncStatus: mwl_sync_status.SYNCED,
        mwlWorklistId: body.worklistId ?? null,
        lastMwlSyncAt: new Date(),
      });
    } else {
      await this.orderRepo
        .createQueryBuilder()
        .update()
        .set({
          mwlSyncStatus: mwl_sync_status.FAILED,
          lastMwlSyncAt: new Date(),
          mwlRetryCount: () => '"mwl_retry_count" + 1',
        })
        .where('id = :id', { id: order.id })
        .execute();
      this.logger.warn(
        `MWL push failed for ${order.accessionNumber} (clinic ${clinicId}): ${body.error ?? 'unknown error'}`,
      );
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STUDIES
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * The gateway uploaded a stable study. Links it to its order by accession
   * number. Unmatched studies are kept (document stays owned by the facility)
   * so staff can attach them later.
   */
  async handleStudyReady(
    clinicId: string,
    body: {
      studyInstanceUid: string;
      accessionNumber?: string | null;
      documentId?: string | null;
      seriesCount?: number;
      imageCount?: number;
      modality?: string | null;
      studyDescription?: string | null;
    },
  ): Promise<{ matched: boolean; orderId?: string }> {
    const accession = (body.accessionNumber ?? '').trim();
    if (body.documentId && !UUID_RE.test(body.documentId)) {
      throw new BadRequestException('Invalid documentId');
    }

    const family = await this.familyOf(clinicId);
    const order = accession
      ? await this.orderRepo.findOne({
          where: [
            { accessionNumber: accession, destinationClinicId: In(family) },
            { accessionNumber: accession, clinicId: In(family), destinationClinicId: IsNull() },
          ],
          relations: ['patient'],
        })
      : null;

    const info = {
      studyInstanceUid: body.studyInstanceUid,
      documentId: body.documentId ?? null,
      seriesCount: body.seriesCount ?? null,
      imageCount: body.imageCount ?? null,
      modality: body.modality ?? null,
      studyDescription: body.studyDescription ?? null,
    };

    if (!order) {
      this.logger.warn(
        `Unmatched study ${body.studyInstanceUid} (accession "${accession}") at clinic ${clinicId}`,
      );
      if (body.documentId) {
        await this.docRepo.update(body.documentId, {
          tags: ['dicom', 'unmatched', `study:${body.studyInstanceUid}`] as any,
        });
      }
      // Kept as an unmatched study (facility's main branch) for staff to attach.
      await this.imagingStudies.recordGatewayStudy(clinicId, info, null);
      this.eventEmitter.emit('ris.study.unmatched', {
        clinicId,
        studyInstanceUid: body.studyInstanceUid,
        accessionNumber: accession || null,
        documentId: body.documentId ?? null,
        modality: body.modality ?? null,
        description: body.studyDescription ?? null,
      });
      return { matched: false };
    }

    // Report row, archive ownership, order status + the patient's imaging history.
    await this.imagingStudies.recordGatewayStudy(clinicId, info, order);

    this.logger.log(
      `Study ${body.studyInstanceUid} linked to ${order.accessionNumber} (clinic ${clinicId})`,
    );
    return { matched: true, orderId: order.id };
  }

  /**
   * A DICOM archive previously uploaded by this facility's gateway: still
   * unlinked, or linked to one of this facility's orders.
   */
  async findOwnArchive(documentId: string, clinicId: string): Promise<string | null> {
    const rows = await this.docRepo.query(
      `SELECT d.id FROM medical_document d
       WHERE d.id = $1 AND d."documentType" = 'DICOM_ARCHIVE'
         AND (
           NOT EXISTS (SELECT 1 FROM radiology_result r WHERE r.result_document_id = d.id)
           OR EXISTS (
             SELECT 1 FROM radiology_result r JOIN ancillary_order o ON o.id = r.order_id
             WHERE r.result_document_id = d.id
               AND (o.destination_clinic_id = ANY($2::uuid[]) OR (o.destination_clinic_id IS NULL AND o.clinic_id = ANY($2::uuid[])))
           )
         )
       LIMIT 1`,
      [documentId, await this.familyOf(clinicId)],
    );
    return rows?.[0]?.id ?? null;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // HEARTBEAT + COMMANDS
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Two-way heartbeat: stores the agent's health report, applies command
   * acknowledgements and returns what the agent should do next.
   */
  async recordHeartbeat(
    clinic: ClinicEntity,
    body: AgentHeartbeatBody,
  ): Promise<{
    facilityName: string | null;
    aeTitle: string;
    desiredState: 'ACTIVE' | 'PAUSED';
    commands: Array<{ id: string; type: string; payload: any }>;
    serverTime: string;
  }> {
    const now = new Date();
    const info = {
      version: DicomAgentService.lo(body?.version, 32) || null,
      bootAt: body?.bootAt ?? null,
      orthancOk: body?.orthancOk ?? null,
      orthancVersion: DicomAgentService.lo(body?.orthancVersion, 32) || null,
      worklistApi: body?.worklistApi ?? null,
      lanIps: Array.isArray(body?.lanIps)
        ? body.lanIps.filter((x) => typeof x === 'string').slice(0, 8)
        : [],
      aeTitle: DicomAgentService.lo(body?.aeTitle, 16) || null,
      dicomPort: Number(body?.dicomPort) || 4242,
      queueDepth: Number(body?.queueDepth) || 0,
      lastStudyAt: body?.lastStudyAt ?? null,
      diskFreeGb: typeof body?.diskFreeGb === 'number' ? body.diskFreeGb : null,
      paused: !!body?.paused,
      /** windows-app | docker | native: decides what Shiffa tells the user when it stops */
      runtime: ['windows-app', 'docker', 'native'].includes(body?.runtime) ? body.runtime : null,
    };

    const wasOfflineNotified = !!clinic.facilityConfig?.agentOfflineNotifiedAt;
    await this.patchFacilityConfig(clinic.id, {
      agentStatus: 'ACTIVE',
      agentLastHeartbeatAt: now.toISOString(),
      agentInfo: info,
      agentOfflineNotifiedAt: null,
    });
    if (wasOfflineNotified) {
      this.notifyOwners(
        clinic.id,
        'Passerelle DICOM de nouveau en ligne',
        `La passerelle d'imagerie de ${clinic.name} est de nouveau connectée.`,
      );
    }

    // Acknowledgements
    for (const ack of body?.acks ?? []) {
      if (!UUID_RE.test(ack?.id || '')) continue;
      await this.commandRepo.update(
        { id: ack.id, clinicId: clinic.id },
        {
          status:
            ack.status === 'DONE'
              ? dicom_agent_command_status.DONE
              : dicom_agent_command_status.FAILED,
          result: (ack.result ?? null) as any,
          completedAt: now,
        },
      );
    }

    // A restart asked before the agent's last boot already happened (the
    // gateway was started again in the meantime): do not restart it twice.
    const bootAt = info.bootAt ? new Date(info.bootAt) : null;
    if (bootAt && !isNaN(bootAt.getTime())) {
      await this.commandRepo
        .createQueryBuilder()
        .update()
        .set({ status: dicom_agent_command_status.EXPIRED })
        .where('clinic_id = :clinicId AND type = :type AND status = :status AND created_at < :bootAt', {
          clinicId: clinic.id,
          type: dicom_agent_command_type.RESTART,
          status: dicom_agent_command_status.PENDING,
          bootAt,
        })
        .execute();
    }

    // Deliver pending commands (oldest first).
    const pending = await this.commandRepo.find({
      where: { clinicId: clinic.id, status: dicom_agent_command_status.PENDING },
      order: { createdAt: 'ASC' },
      take: 10,
    });
    if (pending.length) {
      await this.commandRepo.update(
        { id: In(pending.map((c) => c.id)) },
        { status: dicom_agent_command_status.SENT, sentAt: now },
      );
    }

    return {
      facilityName: clinic.name ?? null,
      aeTitle: clinic.facilityConfig?.dicomAeTitle ?? this.defaultAeTitle(clinic.id),
      desiredState:
        clinic.facilityConfig?.agentDesiredState === 'PAUSED'
          ? 'PAUSED'
          : 'ACTIVE',
      commands: pending.map((c) => ({
        id: c.id,
        type: c.type,
        payload: c.payload ?? {},
      })),
      serverTime: now.toISOString(),
    };
  }

  /** Queue a command for a facility's agent (owner action from the site). */
  async createCommand(
    clinicId: string,
    type: dicom_agent_command_type,
    userId: string,
    payload: Record<string, any> = {},
  ): Promise<DicomAgentCommandEntity> {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    if (!clinic) throw new NotFoundException('Facility not found');
    if (!clinic.facilityConfig?.dicomSecretHash) {
      throw new BadRequestException(
        'The imaging gateway is not installed yet. Generate an activation code first.',
      );
    }

    // Commands are picked up by the running agent on its heartbeat. A stopped
    // gateway cannot be restarted from here: refuse instead of queueing a
    // command that would never run (the PC's watchdog brings it back).
    const LIVE_ONLY = [
      dicom_agent_command_type.RESTART,
      dicom_agent_command_type.UPLOAD_LOGS,
      dicom_agent_command_type.ECHO_TEST,
      dicom_agent_command_type.UPDATE,
    ];
    if (LIVE_ONLY.includes(type) && !this.isReachable(clinic.facilityConfig)) {
      throw new BadRequestException(
        'The gateway is not responding. Check that the gateway computer is on and connected to the internet; the gateway starts by itself with it.',
      );
    }

    let cmdPayload: Record<string, any> = {};
    switch (type) {
      case dicom_agent_command_type.PAUSE:
        await this.patchFacilityConfig(clinicId, { agentDesiredState: 'PAUSED' });
        break;
      case dicom_agent_command_type.RESUME:
        await this.patchFacilityConfig(clinicId, { agentDesiredState: 'ACTIVE' });
        break;
      case dicom_agent_command_type.RESYNC_WORKLIST:
        // Server side: every checked-in order goes back to PENDING.
        await this.orderRepo.query(
          `UPDATE ancillary_order SET mwl_sync_status = 'PENDING', mwl_retry_count = 0
           WHERE type = 'RADIOLOGY'
             AND (destination_clinic_id = $1 OR (destination_clinic_id IS NULL AND clinic_id = $1))
             AND status IN ('RECEIVED','IN_PROGRESS')`,
          [clinicId],
        );
        break;
      case dicom_agent_command_type.UPDATE:
        cmdPayload = { manifest: this.getAgentManifest() };
        break;
      case dicom_agent_command_type.ROTATE_SECRET: {
        // Phase 1: deliver the new secret. Phase 2 happens in verifyAgentSecret
        // when the agent first signs a request with it.
        const newSecret = crypto.randomBytes(32).toString('hex');
        await this.patchFacilityConfig(clinicId, {
          dicomPendingSecretHash: DicomAgentService.sha256(newSecret),
        });
        await this.commandRepo.update(
          {
            clinicId,
            type,
            status: In([
              dicom_agent_command_status.PENDING,
              dicom_agent_command_status.SENT,
            ]),
          },
          { status: dicom_agent_command_status.EXPIRED, payload: null },
        );
        cmdPayload = { newSecret };
        break;
      }
      case dicom_agent_command_type.ECHO_TEST: {
        const host = String(payload?.host ?? '').trim();
        const port = Number(payload?.port);
        const aet = String(payload?.aet ?? '').trim().toUpperCase();
        if (
          !/^[a-zA-Z0-9.\-]{1,253}$/.test(host) ||
          !(port > 0 && port < 65536) ||
          !/^[A-Z0-9_ \-]{1,16}$/.test(aet)
        ) {
          throw new BadRequestException(
            'Scanner host, port (1-65535) and AE title (max 16 chars) are required',
          );
        }
        cmdPayload = { host, port, aet };
        break;
      }
      case dicom_agent_command_type.RESTART:
      case dicom_agent_command_type.UPLOAD_LOGS:
        break;
      default:
        throw new BadRequestException('Unknown command');
    }

    return this.commandRepo.save(
      this.commandRepo.create({
        clinicId,
        type,
        payload: cmdPayload,
        createdBy: userId,
        status: dicom_agent_command_status.PENDING,
      }),
    );
  }

  /** Status card for the facility's Settings page. Never returns secrets. */
  async getAgentOverview(clinicId: string) {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    if (!clinic) throw new NotFoundException('Facility not found');
    const cfg = clinic.facilityConfig ?? {};
    const commands = await this.commandRepo.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
      take: 20,
    });
    return {
      clinicId,
      status: this.computeStatus(cfg),
      desiredState: cfg.agentDesiredState === 'PAUSED' ? 'PAUSED' : 'ACTIVE',
      installedAt: cfg.agentInstalledAt ?? null,
      lastHeartbeatAt: cfg.agentLastHeartbeatAt ?? null,
      info: cfg.agentInfo ?? null,
      // The AE title scanners must call is the gateway's real one (reported by the agent).
      aeTitle: cfg.agentInfo?.aeTitle ?? cfg.dicomAeTitle ?? this.defaultAeTitle(clinicId),
      dicomPort: cfg.agentInfo?.dicomPort ?? 4242,
      activationPending:
        !!cfg.activationCodeHash &&
        !!cfg.activationCodeExpiresAt &&
        new Date(cfg.activationCodeExpiresAt).getTime() > Date.now(),
      activationExpiresAt: cfg.activationCodeExpiresAt ?? null,
      rotationPending: !!cfg.dicomPendingSecretHash,
      latestAgentVersion: this.getAgentManifest().version,
      commands: commands.map((c) => ({
        id: c.id,
        type: c.type,
        status: c.status,
        // strip secrets / bundles from what the browser sees
        payload:
          c.type === dicom_agent_command_type.ECHO_TEST ? c.payload : null,
        result: c.result,
        createdAt: c.createdAt,
        sentAt: c.sentAt,
        completedAt: c.completedAt,
      })),
    };
  }

  /** Heard from recently enough to pick up a command now. */
  private isReachable(cfg: Record<string, any> | null | undefined): boolean {
    const last = cfg?.agentLastHeartbeatAt ? new Date(cfg.agentLastHeartbeatAt).getTime() : 0;
    return Date.now() - last <= ONLINE_WITHIN_MIN * 60_000;
  }

  /**
   * Releases the gateway of a facility: its credentials stop working (the
   * gateway notices at its next heartbeat, forgets this facility and waits to
   * be connected again — e.g. to another facility). Images already received
   * stay in Shiffa.
   */
  async disconnectAgent(clinicId: string): Promise<{ disconnected: true }> {
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    if (!clinic) throw new NotFoundException('Facility not found');
    await this.patchFacilityConfig(clinicId, {
      dicomSecretHash: null,
      dicomPendingSecretHash: null,
      activationCodeHash: null,
      activationCodeExpiresAt: null,
      agentStatus: null,
      agentInfo: null,
      agentInstalledAt: null,
      agentLastHeartbeatAt: null,
      agentOfflineNotifiedAt: null,
    });
    await this.commandRepo.update(
      {
        clinicId,
        status: In([dicom_agent_command_status.PENDING, dicom_agent_command_status.SENT]),
      },
      { status: dicom_agent_command_status.EXPIRED, completedAt: new Date() },
    );
    this.logger.log(`Gateway disconnected from clinic ${clinicId}`);
    return { disconnected: true };
  }

  computeStatus(cfg: Record<string, any>): AgentLiveStatus {
    if (!cfg?.dicomSecretHash) {
      return cfg?.activationCodeHash ? 'WAITING_ACTIVATION' : 'NOT_INSTALLED';
    }
    const last = cfg.agentLastHeartbeatAt
      ? new Date(cfg.agentLastHeartbeatAt).getTime()
      : null;
    const minutes = last ? (Date.now() - last) / 60_000 : Infinity;
    if (minutes > OFFLINE_AFTER_MIN) return 'OFFLINE';
    if (cfg.agentDesiredState === 'PAUSED' || cfg.agentInfo?.paused) return 'PAUSED';
    if (
      minutes > ONLINE_WITHIN_MIN ||
      cfg.agentInfo?.orthancOk === false ||
      cfg.agentInfo?.worklistApi === false
    ) {
      return 'DEGRADED';
    }
    return 'ONLINE';
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FLEET (platform admins only)
  // ─────────────────────────────────────────────────────────────────────────

  async getFleetStatus() {
    const clinics = await this.clinicRepo
      .createQueryBuilder('c')
      .select(['c.id', 'c.name', 'c.facilityType', 'c.facilityConfig'])
      .where(
        `c.facility_config ? 'dicomSecretHash' OR c.facility_config ? 'activationCodeHash'`,
      )
      .getMany();

    return clinics.map((c) => {
      const cfg = c.facilityConfig ?? {};
      const last = cfg.agentLastHeartbeatAt
        ? new Date(cfg.agentLastHeartbeatAt).getTime()
        : null;
      return {
        clinicId: c.id,
        name: c.name,
        facilityType: c.facilityType,
        status: this.computeStatus(cfg),
        lastHeartbeatAt: cfg.agentLastHeartbeatAt ?? null,
        minutesSinceLastHeartbeat: last
          ? Math.floor((Date.now() - last) / 60_000)
          : null,
        version: cfg.agentInfo?.version ?? null,
        orthancOk: cfg.agentInfo?.orthancOk ?? null,
        queueDepth: cfg.agentInfo?.queueDepth ?? null,
        lastStudyAt: cfg.agentInfo?.lastStudyAt ?? null,
      };
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // AGENT BUNDLE (installer + UPDATE command)
  // ─────────────────────────────────────────────────────────────────────────

  resolveAgentDir(): string | null {
    const candidates = [
      path.join(process.cwd(), 'shiffa-dicom-agent'),
      path.join(process.cwd(), '..', 'shiffa-dicom-agent'),
      '/opt/shiffa-agent',
      path.join(process.cwd(), 'agent-assets'),
    ];
    return (
      candidates.find((d) => fs.existsSync(path.join(d, 'agent.js'))) ?? null
    );
  }

  private manifestCache: { at: number; value: any } | null = null;

  /** Version + sha256 of every bundle file; the agent verifies before applying an update. */
  getAgentManifest(): {
    version: string | null;
    files: Array<{ name: string; sha256: string; size: number }>;
  } {
    if (this.manifestCache && Date.now() - this.manifestCache.at < 60_000) {
      return this.manifestCache.value;
    }
    const dir = this.resolveAgentDir();
    if (!dir) return { version: null, files: [] };
    let version: string | null = null;
    try {
      version = JSON.parse(
        fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
      ).version;
    } catch {
      version = null;
    }
    const files = AGENT_BUNDLE_FILES.filter((f) =>
      fs.existsSync(path.join(dir, f)),
    ).map((name) => {
      const buf = fs.readFileSync(path.join(dir, name));
      return {
        name,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        size: buf.length,
      };
    });
    const value = { version, files };
    this.manifestCache = { at: Date.now(), value };
    return value;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // LIVENESS CRON
  // ─────────────────────────────────────────────────────────────────────────

  @OnEvent('cron.dicom-agent.offline-check')
  async checkOfflineAgents(): Promise<void> {
    try {
      const cutoff = new Date(Date.now() - OFFLINE_AFTER_MIN * 60_000).toISOString();
      const rows: Array<{ id: string; name: string }> = await this.clinicRepo.query(
        `SELECT id, name FROM clinic
         WHERE facility_config ? 'dicomSecretHash'
           AND (facility_config->>'agentLastHeartbeatAt') < $1
           AND NOT (facility_config ? 'agentOfflineNotifiedAt')`,
        [cutoff],
      );
      for (const c of rows) {
        await this.patchFacilityConfig(c.id, {
          agentOfflineNotifiedAt: new Date().toISOString(),
        });
        this.notifyOwners(
          c.id,
          'Passerelle DICOM hors ligne',
          `La passerelle d'imagerie de ${c.name} ne répond plus depuis plus de ${OFFLINE_AFTER_MIN} minutes. Les patients n'apparaîtront plus sur les appareils et les images ne remonteront pas.`,
        );
      }

      // Commands nobody picked up within 24 h
      await this.commandRepo.update(
        {
          status: In([
            dicom_agent_command_status.PENDING,
            dicom_agent_command_status.SENT,
          ]),
          createdAt: LessThan(new Date(Date.now() - COMMAND_TTL_MS)),
        },
        { status: dicom_agent_command_status.EXPIRED, payload: null },
      );
    } catch (e: any) {
      this.logger.error(`Offline check failed: ${e.message}`, e.stack);
    }
  }

  private async notifyOwners(clinicId: string, title: string, message: string) {
    try {
      const owners: Array<{ user_id: string }> = await this.clinicRepo.query(
        `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1
         UNION
         SELECT fo.user_id FROM facility_ownership fo WHERE fo.clinic_id = $1`,
        [clinicId],
      );
      const recipientIds = [...new Set(owners.map((o) => o.user_id))];
      if (!recipientIds.length) return;
      this.eventEmitter.emit('notification.dispatch', {
        type: 'ris.agent.status',
        category: notification_category.MAINTENANCE_ALERT,
        recipientIds,
        title,
        message,
        data: { clinicId },
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      });
    } catch (e: any) {
      this.logger.warn(`Could not notify owners of ${clinicId}: ${e.message}`);
    }
  }
}
