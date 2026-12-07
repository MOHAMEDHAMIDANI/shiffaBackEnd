import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { LabResultEntity } from 'src/orders/entity/lab_result.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { OrdersService } from 'src/orders/orders.service';
import { DocumentSigningService } from 'src/common/signing/document-signing.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { ancillary_order_status, ancillary_order_type, notification_category, NotificationChannel } from 'src/common/enum/all.enum';
import { LabReportEntity } from './entity/lab-report.entity';
import { LabOrderItemEntity } from './entity/lab-order-item.entity';
import { LabResultValueEntity } from './entity/lab-result-value.entity';
import { LabScope } from './lab-scope.service';
import { LabOrderService } from './lab-order.service';
import { isCritical, LabFlag } from './lab-rules';

/** What the biologist's signature covers (rebuilt from the values to verify). */
export function labReportCanonical(input: {
  orderId: string;
  accessionNumber: string;
  patientId: string;
  version: number;
  partial: boolean;
  comment: string | null;
  values: Array<{ code: string; value: string | null; unit: string | null; flag: string; refLow: string | null; refHigh: string | null }>;
}) {
  const num = (v: string | null) => (v === null || v === undefined || v === '' ? null : String(Number(v)));
  return {
    kind: 'lab_report',
    orderId: input.orderId,
    accessionNumber: input.accessionNumber,
    patientId: input.patientId,
    version: input.version,
    partial: !!input.partial,
    comment: (input.comment ?? '').trim() || null,
    values: [...input.values]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((v) => ({
        code: v.code,
        value: v.value === null ? null : String(v.value).trim(),
        unit: v.unit ?? null,
        flag: v.flag,
        refLow: num(v.refLow),
        refHigh: num(v.refHigh),
      })),
  };
}

const FLAG_FR: Record<string, string> = { L: 'bas', H: 'élevé', LL: 'critique bas', HH: 'critique haut', A: 'anormal' };

/**
 * Phase B2: biological validation and the signed report.
 * Only a doctor linked to the lab (the biologist) signs, with the same
 * Ed25519 keys as prescriptions and radiology reports. Each signature is a
 * new report version; a correction supersedes the previous version.
 */
@Injectable()
export class LabReportService {
  private readonly logger = new Logger(LabReportService.name);

  constructor(
    @InjectRepository(LabReportEntity) private readonly reports: Repository<LabReportEntity>,
    @InjectRepository(LabOrderItemEntity) private readonly items: Repository<LabOrderItemEntity>,
    @InjectRepository(LabResultValueEntity) private readonly values: Repository<LabResultValueEntity>,
    @InjectRepository(AncillaryOrderEntity) private readonly orders: Repository<AncillaryOrderEntity>,
    @InjectRepository(LabResultEntity) private readonly legacy: Repository<LabResultEntity>,
    @InjectRepository(PatientEntity) private readonly patients: Repository<PatientEntity>,
    private readonly labOrders: LabOrderService,
    private readonly ordersService: OrdersService,
    private readonly signing: DocumentSigningService,
    private readonly access: PatientAccessService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
  ) {}

  // ─── Biologist ────────────────────────────────────────────────────────────

  /** Doctor id of the caller if they may sign for this lab (a linked doctor), else 403. */
  async biologistId(user: any, clinicId: string): Promise<string> {
    const doctorId = await this.access.getFacilityDoctorId(user, clinicId);
    if (!doctorId) {
      throw new ForbiddenException({
        code: 'LAB_BIOLOGIST_ONLY',
        message: 'Only a biologist (a doctor linked to the lab) can validate and sign',
      });
    }
    return doctorId;
  }

  /** Requests with technically validated results waiting for the biologist. */
  async toSign(scope: LabScope) {
    const rows: any[] = await this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.priority, o.patient_id AS "patientId",
              count(*) FILTER (WHERE i.status = 'TECH_VALIDATED')::int AS "toSign",
              count(*) FILTER (WHERE i.status <> 'CANCELLED')::int AS "total",
              bool_or(v.flag IN ('LL', 'HH')) AS critical,
              min(v.tech_validated_at) AS "since"
         FROM ancillary_order o
         JOIN lab_order_item i ON i.order_id = o.id
         LEFT JOIN lab_result_value v ON v.order_item_id = i.id
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1
          AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid)
        GROUP BY o.id
       HAVING count(*) FILTER (WHERE i.status = 'TECH_VALIDATED') > 0
        ORDER BY bool_or(v.flag IN ('LL', 'HH')) DESC, (o.priority::text <> 'ROUTINE') DESC, min(v.tech_validated_at) ASC
        LIMIT 200`,
      [scope.clinicId, scope.branchId],
    );
    const ps = rows.length ? await this.patients.find({ where: { id: In(rows.map((r) => r.patientId)) } }) : [];
    const byId = new Map(ps.map((p) => [p.id, p]));
    return rows.map((r) => {
      const p = byId.get(r.patientId);
      return { ...r, patient: p ? { id: p.id, firstName: p.firstName, lastName: p.lastName, dateOfBirth: p.dateOfBirth, gender: p.gender } : null };
    });
  }

  /**
   * The biologist validates technically validated results and signs the
   * report. Partial reports are allowed (the rest follows in a new version).
   */
  async sign(scope: LabScope, orderId: string, user: any, dto: { itemIds?: string[]; comment?: string | null }) {
    const doctorId = await this.biologistId(user, scope.clinicId);
    const order = await this.labOrders.ownOrder(scope, orderId);
    if (!['IN_PROGRESS', 'RESULT_READY'].includes(order.status)) {
      throw new BadRequestException('Nothing to sign on this request');
    }
    const where: any = { orderId, status: 'TECH_VALIDATED' };
    if (dto.itemIds?.length) where.id = In(dto.itemIds);
    const toValidate = await this.items.find({ where });
    const already = await this.items.count({ where: { orderId, status: 'BIO_VALIDATED' } });
    if (!toValidate.length && !already) throw new BadRequestException('Validate the results technically first');

    const now = new Date();
    await this.dataSource.transaction(async (m) => {
      if (toValidate.length) {
        await m.update(LabOrderItemEntity, { id: In(toValidate.map((i) => i.id)) }, { status: 'BIO_VALIDATED' });
        await m.update(
          LabResultValueEntity,
          { orderItemId: In(toValidate.map((i) => i.id)) },
          { bioValidatedBy: user.sub, bioValidatedAt: now },
        );
      }
    });

    const { report, payload } = await this.buildAndSign(order, doctorId, user.sub, dto.comment ?? null);
    const remaining = await this.items.count({
      where: { orderId, status: In(['ORDERED', 'COLLECTED', 'IN_ANALYSIS', 'TECH_VALIDATED']) },
    });

    await this.writeLegacyResult(order, payload, report, user.sub);

    if (!remaining && order.status === ancillary_order_status.IN_PROGRESS) {
      // Notifies the prescriber (ORDER_RESULT_READY) through the orders module.
      await this.ordersService.updateOrderStatus(order.id, ancillary_order_status.RESULT_READY, user.sub);
    }
    await this.notifyPatient(order, report, !remaining);
    return this.reportView(order.id, { includeDrafts: true });
  }

  /** Correct a validated result: it goes back to entry; the next signature supersedes the report. */
  async reopen(scope: LabScope, orderId: string, user: any, itemIds: string[], reason: string) {
    await this.biologistId(user, scope.clinicId);
    if (!reason?.trim()) throw new BadRequestException('Give the reason of the correction');
    const order = await this.labOrders.ownOrder(scope, orderId);
    const items = await this.items.find({ where: { orderId, id: In(itemIds ?? []), status: 'BIO_VALIDATED' } });
    if (!items.length) throw new BadRequestException('Choose validated results to correct');
    await this.items.update({ id: In(items.map((i) => i.id)) }, { status: 'IN_ANALYSIS' });
    await this.values.update(
      { orderItemId: In(items.map((i) => i.id)) },
      { bioValidatedAt: null, bioValidatedBy: null, techValidatedAt: null, techValidatedBy: null },
    );
    if (order.status === ancillary_order_status.RESULT_READY) {
      await this.ordersService.updateOrderStatus(order.id, ancillary_order_status.IN_PROGRESS, user.sub, `Correction : ${reason.trim()}`);
    }
    this.logger.log(`Lab ${order.accessionNumber}: ${items.length} result(s) reopened by ${user.sub}: ${reason.trim()}`);
    return { reopened: items.length };
  }

  private async signedValues(orderId: string) {
    const rows: any[] = await this.dataSource.query(
      `SELECT t.code, t.name_fr AS name, t.section, t.unit AS "testUnit", t.result_type AS "resultType", t.sort,
              v.value_num AS "valueNum", v.value_text AS "valueText", v.unit, v.flag, v.ref_low AS "refLow",
              v.ref_high AS "refHigh", v.ref_text AS "refText", v.previous_value AS "previousValue",
              v.previous_at AS "previousAt", v.bio_validated_at AS "validatedAt", i.panel_id AS "panelId",
              lp.name_fr AS "panel", i.sort AS "itemSort"
         FROM lab_order_item i
         JOIN lab_test t ON t.id = i.test_id
         JOIN lab_result_value v ON v.order_item_id = i.id
         LEFT JOIN lab_panel lp ON lp.id = i.panel_id
        WHERE i.order_id = $1 AND i.status = 'BIO_VALIDATED'
        ORDER BY i.sort`,
      [orderId],
    );
    return rows.map((r) => ({
      ...r,
      value: r.valueNum !== null ? String(Number(r.valueNum)) : r.valueText,
    }));
  }

  private payloadOf(order: AncillaryOrderEntity, report: Pick<LabReportEntity, 'version' | 'partial' | 'comment'>, vals: any[]) {
    return labReportCanonical({
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      patientId: order.patientId,
      version: report.version,
      partial: report.partial,
      comment: report.comment,
      values: vals.map((v) => ({ code: v.code, value: v.value, unit: v.unit, flag: v.flag, refLow: v.refLow, refHigh: v.refHigh })),
    });
  }

  private async buildAndSign(order: AncillaryOrderEntity, doctorId: string, userId: string, comment: string | null) {
    const vals = await this.signedValues(order.id);
    const remaining = await this.items.count({
      where: { orderId: order.id, status: In(['ORDERED', 'COLLECTED', 'IN_ANALYSIS', 'TECH_VALIDATED']) },
    });
    const last = await this.reports.findOne({ where: { orderId: order.id }, order: { version: 'DESC' } });
    const draft = { version: (last?.version ?? 0) + 1, partial: remaining > 0, comment: comment?.trim() || null };
    const payload = this.payloadOf(order, draft, vals);
    const sig = await this.signing.sign(doctorId, payload);
    const report = await this.dataSource.transaction(async (m) => {
      await m.update(LabReportEntity, { orderId: order.id, status: 'SIGNED' }, { status: 'SUPERSEDED' });
      return m.save(
        m.create(LabReportEntity, {
          orderId: order.id,
          version: draft.version,
          status: 'SIGNED',
          partial: draft.partial,
          comment: draft.comment,
          signedAt: sig.signedAt,
          signedByDoctorId: doctorId,
          signedByUserId: userId,
          canonicalHash: sig.canonicalHash,
          docSignature: sig.docSignature,
          qrToken: crypto.randomBytes(16).toString('hex'),
        }),
      );
    });
    return { report, payload, vals };
  }

  /** Keep the doctor-side views (orders tab, EHR timeline) fed through lab_result. */
  private async writeLegacyResult(order: AncillaryOrderEntity, payload: any, report: LabReportEntity, userId: string) {
    const vals = await this.signedValues(order.id);
    const row = (await this.legacy.findOne({ where: { orderId: order.id } })) ?? this.legacy.create({ orderId: order.id });
    row.resultsData = vals.map((v) => ({
      testName: v.name,
      testCode: v.code,
      value: v.value,
      unit: v.unit,
      referenceRange: [v.refLow != null ? Number(v.refLow) : null, v.refHigh != null ? Number(v.refHigh) : null]
        .map((x) => (x === null ? '' : String(x)))
        .join(' - ')
        .replace(/^ - | - $/g, '') || v.refText || null,
      isAbnormal: v.flag !== 'N',
      flag: v.flag,
    }));
    row.hasCriticalValues = vals.some((v) => isCritical(v.flag as LabFlag));
    row.notes = report.comment;
    row.pdfUrl = `/lab-results/orders/${order.id}/pdf`;
    row.interpretedAt = report.signedAt;
    row.performedById = userId;
    await this.legacy.save(row);
  }

  private async notifyPatient(order: AncillaryOrderEntity, report: LabReportEntity, complete: boolean) {
    const recipientIds = await patientNotificationRecipients(this.dataSource, order.patientId);
    if (!recipientIds.length) return;
    const [lab] = await this.dataSource.query(`SELECT name FROM clinic WHERE id = $1`, [order.destinationClinicId]);
    this.events.emit('notification.dispatch', {
      type: 'lis.results.ready',
      category: notification_category.ORDER_RESULT_READY,
      recipientIds,
      title: complete ? 'Vos résultats d\'analyses sont prêts' : 'Une partie de vos résultats est prête',
      message: `${lab?.name ?? 'Le laboratoire'} · ${order.accessionNumber}${report.version > 1 ? ' (version corrigée)' : ''}`,
      data: { orderId: order.id, patientId: order.patientId, link: `/User/LabResults?order=${order.id}` },
      // One per report version: a corrected report is a new notification.
      groupKey: `lis:${order.id}:${report.version}`,
      channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
    });
  }

  // ─── Views ────────────────────────────────────────────────────────────────

  /** Latest signed report of an order with its values and signature state. */
  async reportView(orderId: string, opts: { includeDrafts?: boolean } = {}) {
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.LAB) throw new NotFoundException('Lab request not found');
    const report = await this.reports.findOne({ where: { orderId, status: 'SIGNED' }, order: { version: 'DESC' } });
    const vals = await this.signedValues(orderId);
    const [lab] = await this.dataSource.query(
      `SELECT c.name, concat_ws(', ', b.address, b.commune) AS "branchName", b.address, b."phoneNumber" AS phone
         FROM clinic c LEFT JOIN clinic_branch b ON b.id = COALESCE($2::uuid, (SELECT id FROM clinic_branch WHERE clinic_id = c.id ORDER BY "isMainBranch" DESC LIMIT 1))
        WHERE c.id = $1`,
      [order.destinationClinicId, order.destinationBranchId ?? null],
    );
    const [signer] = report?.signedByDoctorId
      ? await this.dataSource.query(
          `SELECT u."firstName", u."lastName", d.specialization FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1`,
          [report.signedByDoctorId],
        )
      : [];
    let signatureState: 'SIGNED' | 'MODIFIED' | 'UNSIGNED' = 'UNSIGNED';
    if (report) {
      const payload = this.payloadOf(order, report, vals);
      signatureState = this.signing.stateOf(report, payload) === 'SIGNED' ? 'SIGNED' : 'MODIFIED';
    }
    return {
      orderId,
      accessionNumber: order.accessionNumber,
      status: order.status,
      lab: lab ?? null,
      report: report
        ? {
            id: report.id,
            version: report.version,
            partial: report.partial,
            comment: report.comment,
            signedAt: report.signedAt,
            signer: signer ? `Dr ${signer.firstName ?? ''} ${signer.lastName ?? ''}`.trim() : null,
            signatureState,
          }
        : null,
      values: report || opts.includeDrafts ? vals : [],
    };
  }

  /** Doctor / clinic side: any user who may read the order. */
  async reportForReader(user: any, orderId: string) {
    if (!(await this.access.canAccessOrder(user, orderId, 'read'))) throw new ForbiddenException('No access to this request');
    return this.reportView(orderId);
  }

  async assertCanRead(user: any, orderId: string) {
    if (!(await this.access.canAccessOrder(user, orderId, 'read'))) throw new ForbiddenException('No access to this request');
  }

  /** The prescriber acknowledges the critical values of a request. */
  async ackCritical(user: any, orderId: string) {
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Request not found');
    const allowed = order.requesterId === user.sub || (await this.access.canClinicalPatient(user, order.patientId));
    if (!allowed) throw new ForbiddenException('Only the prescriber can acknowledge');
    const res = await this.dataSource.query(
      `UPDATE lab_result_value v SET critical_acked_at = now(), critical_acked_by = $2
         FROM lab_order_item i
        WHERE i.id = v.order_item_id AND i.order_id = $1 AND v.flag IN ('LL', 'HH') AND v.critical_acked_at IS NULL`,
      [orderId, user.sub],
    );
    return { acknowledged: Array.isArray(res) ? res[1] ?? 0 : 0 };
  }

  /**
   * Every 10 minutes: critical values not acknowledged by the prescriber
   * 30-40 minutes after the alert → the lab's managers and biologists are
   * told to call the prescriber / patient (once: the window is 10 minutes).
   */
  @OnEvent('cron.lab.critical-escalation')
  async escalateCriticals() {
    const rows: Array<{ order_id: string; accession_number: string; clinic_id: string }> = await this.dataSource
      .query(
        `SELECT DISTINCT o.id AS order_id, o.accession_number, o.destination_clinic_id AS clinic_id
           FROM lab_result_value v
           JOIN lab_order_item i ON i.id = v.order_item_id
           JOIN ancillary_order o ON o.id = i.order_id
          WHERE v.flag IN ('LL', 'HH') AND v.critical_acked_at IS NULL
            AND v.critical_notified_at <= now() - interval '30 minutes'
            AND v.critical_notified_at > now() - interval '40 minutes'`,
      )
      .catch(() => []);
    for (const r of rows) {
      const staff: Array<{ user_id: string }> = await this.dataSource
        .query(
          `SELECT user_id FROM facility_ownership WHERE clinic_id = $1 AND is_active = true
           UNION SELECT cs.user_id FROM clinic_staff cs WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE' AND cs.role = 'CLINIC_ADMIN'
           UNION SELECT d.user_id FROM doctor_branch_associations dba JOIN clinic_branch cb ON cb.id = dba.branch_id
                   JOIN doctor d ON d.id = dba.doctor_id WHERE cb.clinic_id = $1 AND dba."isActive" = true`,
          [r.clinic_id],
        )
        .catch(() => []);
      const recipientIds = [...new Set(staff.map((s) => s.user_id).filter(Boolean))];
      if (!recipientIds.length) continue;
      this.events.emit('notification.dispatch', {
        type: 'lis.critical.unacknowledged',
        category: notification_category.ORDER_CRITICAL_FINDING,
        recipientIds,
        title: 'Valeur critique non prise en compte',
        message: `${r.accession_number} : le prescripteur n'a pas confirmé depuis 30 min. Appelez-le ou appelez le patient.`,
        data: { orderId: r.order_id, route: `/Lab/Results?order=${r.order_id}` },
        channels: [NotificationChannel.IN_APP],
      });
    }
  }

  // ─── Public verification ─────────────────────────────────────────────────

  async verifyPublic(token: string) {
    if (!/^[0-9a-f]{32}$/i.test(token ?? '')) throw new NotFoundException('Report not found');
    const report = await this.reports.findOne({ where: { qrToken: token.toLowerCase() } });
    if (!report) throw new NotFoundException('Report not found');
    const order = await this.orders.findOne({ where: { id: report.orderId } });
    const patient = order ? await this.patients.findOne({ where: { id: order.patientId } }) : null;
    // Values of this version: rebuilt from the current values; any change after
    // signing (or a newer version) shows here.
    const vals = await this.signedValues(report.orderId);
    const outcome = await this.signing.verify(report, this.payloadOf(order!, report, vals));
    const [lab] = await this.dataSource.query(`SELECT name FROM clinic WHERE id = $1`, [order?.destinationClinicId]);
    const [signer] = report.signedByDoctorId
      ? await this.dataSource.query(
          `SELECT u."firstName", u."lastName" FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1`,
          [report.signedByDoctorId],
        )
      : [];
    const initials = (s?: string | null) => (s ? `${s.trim().charAt(0).toUpperCase()}.` : '');
    return {
      outcome: report.status === 'SUPERSEDED' ? 'SUPERSEDED' : outcome,
      accessionNumber: order?.accessionNumber,
      lab: lab?.name ?? null,
      version: report.version,
      partial: report.partial,
      signedAt: report.signedAt,
      signer: signer ? `Dr ${signer.firstName ?? ''} ${signer.lastName ?? ''}`.trim() : null,
      patient: patient
        ? { initials: `${initials(patient.lastName)} ${initials(patient.firstName)}`.trim(), birthYear: patient.dateOfBirth ? new Date(patient.dateOfBirth).getFullYear() : null }
        : null,
      tests: outcome === 'VALID' && report.status === 'SIGNED' ? vals.map((v) => v.name) : [],
    };
  }

  async reportIdForToken(token: string): Promise<string> {
    if (!/^[0-9a-f]{32}$/i.test(token ?? '')) throw new NotFoundException('Report not found');
    const report = await this.reports.findOne({ where: { qrToken: token.toLowerCase(), status: 'SIGNED' } });
    if (!report) throw new NotFoundException('Report not found');
    return report.orderId;
  }

  // ─── Patient side ─────────────────────────────────────────────────────────

  /** Every lab request of a patient (any lab), with status and report state. */
  async patientRequests(patientId: string, clinicId?: string) {
    const params: any[] = [patientId];
    let byClinic = '';
    if (clinicId) {
      params.push(clinicId);
      byClinic = 'AND o.destination_clinic_id = $2';
    }
    const rows: any[] = await this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.created_at AS "createdAt",
              o.scheduled_for AS "scheduledFor", o.checked_in_at AS "checkedInAt", o.online_booked AS "onlineBooked",
              tk.id AS "ticketId", tk."ticketDisplay" AS "ticketDisplay", tk.status AS "ticketStatus", tk."positionInQueue" AS "ticketPosition",
              (SELECT min(sp.collected_at) FROM lab_specimen sp WHERE sp.order_id = o.id) AS "collectedAt",
              o.destination_clinic_id AS "labId", c.name AS "labName", concat_ws(', ', b.address, b.commune) AS "branchName",
              u."firstName" AS "doctorFirstName", u."lastName" AS "doctorLastName",
              d."requestedTests" AS "requestedTests",
              (SELECT array_agg(t.name_fr ORDER BY i.sort) FROM lab_order_item i JOIN lab_test t ON t.id = i.test_id
                WHERE i.order_id = o.id AND i.status <> 'CANCELLED') AS tests,
              r.signed_at AS "signedAt", r.version, r.partial,
              (SELECT count(*)::int FROM lab_order_item i JOIN lab_result_value v ON v.order_item_id = i.id
                WHERE i.order_id = o.id AND i.status = 'BIO_VALIDATED' AND v.flag <> 'N') AS "abnormalCount"
         FROM ancillary_order o
         LEFT JOIN clinic c ON c.id = o.destination_clinic_id
         LEFT JOIN clinic_branch b ON b.id = o.destination_branch_id
         LEFT JOIN "user" u ON u.id = o.requester_id AND o.destination_mode::text <> 'INTERNAL'
         LEFT JOIN lab_order_detail d ON d.order_id = o.id
         LEFT JOIN queue_ticket tk ON tk.id = o.queue_ticket_id
         LEFT JOIN LATERAL (SELECT signed_at, version, partial FROM lab_report
                             WHERE order_id = o.id AND status = 'SIGNED' ORDER BY version DESC LIMIT 1) r ON true
        WHERE o.type = 'LAB' AND o.patient_id = $1 AND o.status::text NOT IN ('DRAFT', 'CANCELLED') ${byClinic}
        ORDER BY o.created_at DESC
        LIMIT 200`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      accessionNumber: r.accessionNumber,
      status: r.status,
      createdAt: r.createdAt,
      // Status timeline: asked → booked → arrived (ticket) → sample taken → result
      scheduledFor: r.scheduledFor ?? null,
      onlineBooked: !!r.onlineBooked,
      checkedInAt: r.checkedInAt ?? null,
      collectedAt: r.collectedAt ?? null,
      ticket: r.ticketId
        ? { id: r.ticketId, display: r.ticketDisplay, status: r.ticketStatus, position: r.ticketPosition ?? null }
        : null,
      lab: r.labId ? { id: r.labId, name: r.labName, branchName: r.branchName } : null,
      requestingDoctor: [r.doctorFirstName, r.doctorLastName].filter(Boolean).join(' ') || null,
      tests: r.tests ?? (r.requestedTests ?? []).map((t: any) => t?.testName ?? t?.name ?? String(t)),
      report: r.signedAt ? { signedAt: r.signedAt, version: r.version, partial: r.partial, abnormalCount: r.abnormalCount } : null,
    }));
  }

  /** One report of the patient (only signed values are shown). */
  async patientReport(patientId: string, orderId: string) {
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order || order.patientId !== patientId || order.type !== ancillary_order_type.LAB) {
      throw new NotFoundException('Report not found');
    }
    return this.reportView(orderId);
  }

  async assertPatientOrder(patientId: string, orderId: string) {
    const order = await this.orders.findOne({ where: { id: orderId }, select: ['id', 'patientId', 'type'] });
    if (!order || order.patientId !== patientId || order.type !== ancillary_order_type.LAB) {
      throw new NotFoundException('Report not found');
    }
  }

  /** Signed values of one test over time, for the patient's trend chart. */
  async trend(patientId: string, testCode: string) {
    const rows: any[] = await this.dataSource.query(
      `SELECT v.value_num AS value, v.unit, v.ref_low AS "refLow", v.ref_high AS "refHigh", v.flag,
              v.bio_validated_at AS at, o.accession_number AS "accessionNumber", c.name AS lab,
              t.name_fr AS name, t.code
         FROM lab_result_value v
         JOIN lab_test t ON t.id = v.test_id
         JOIN lab_order_item i ON i.id = v.order_item_id
         JOIN ancillary_order o ON o.id = i.order_id
         LEFT JOIN clinic c ON c.id = o.destination_clinic_id
        WHERE v.patient_id = $1 AND t.code = $2 AND i.status = 'BIO_VALIDATED' AND v.value_num IS NOT NULL
        ORDER BY v.bio_validated_at ASC
        LIMIT 200`,
      [patientId, String(testCode).toUpperCase().slice(0, 30)],
    );
    return rows.map((r) => ({
      ...r,
      value: Number(r.value),
      refLow: r.refLow !== null ? Number(r.refLow) : null,
      refHigh: r.refHigh !== null ? Number(r.refHigh) : null,
      flagLabel: FLAG_FR[r.flag] ?? null,
    }));
  }

  /** Tests the patient has signed results for (to pick a trend). */
  async trendableTests(patientId: string) {
    return this.dataSource.query(
      `SELECT t.code, t.name_fr AS name, t.unit, count(*)::int AS points, max(v.bio_validated_at) AS last
         FROM lab_result_value v
         JOIN lab_test t ON t.id = v.test_id
         JOIN lab_order_item i ON i.id = v.order_item_id
        WHERE v.patient_id = $1 AND i.status = 'BIO_VALIDATED' AND v.value_num IS NOT NULL
        GROUP BY t.code, t.name_fr, t.unit
        ORDER BY max(v.bio_validated_at) DESC`,
      [patientId],
    );
  }
}
