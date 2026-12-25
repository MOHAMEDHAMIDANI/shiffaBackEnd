import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { OrdersService } from 'src/orders/orders.service';
import { PatientResolverService } from 'src/patient/patient-resolver.service';
import {
  order_priority,
  ancillary_order_status,
  ancillary_order_type,
  destination_mode,
  gender_type,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { isFullNameQuery, matchesFullName, matchesPhone, phoneKey } from 'src/common/utils/patient-match';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';

import { LabCatalogService } from './lab-catalog.service';
import { LabScope } from './lab-scope.service';
import { LabOrderItemEntity } from './entity/lab-order-item.entity';
import { LabSpecimenEntity } from './entity/lab-specimen.entity';
import { LabResultValueEntity } from './entity/lab-result-value.entity';
import { LabTestEntity } from './entity/lab-test.entity';
import {
  ageInDays,
  ageInYears,
  choiceFlag,
  computeFormula,
  deltaExceeded,
  isCritical,
  LabFlag,
  numericFlag,
  pickRange,
  roundTo,
  sexOf,
  specimenBarcode,
  tubeKey,
} from './lab-rules';

/** Requests any lab may take over (a doctor's order is not bound to one lab). */
const MOVABLE_MODES = ['PATIENT', 'EXTERNAL', 'SHIFFA_LAB'];
/** Order statuses a lab still works on. */
const OPEN_STATUSES = ['SUBMITTED', 'SCHEDULED', 'RECEIVED', 'IN_PROGRESS', 'RESULT_READY'];

export interface WalkInDto {
  patientId?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  birthDate?: string;
  gender?: 'MALE' | 'FEMALE';
  catalogItemIds: string[];
  priority?: 'ROUTINE' | 'URGENT' | 'STAT';
  prescriberName?: string;
  clinicalIndication?: string;
}

export interface ResultInput {
  itemId: string;
  value: string | number | null;
  comment?: string | null;
}

/**
 * The lab workflow on top of ancillary_order (type LAB):
 * inbox → receive (tests + tubes) → collect → enter results → technical
 * validation. Biological validation and the signed report come in phase B2.
 * Every method takes the lab (clinicId) and only touches orders sent to it.
 */
@Injectable()
export class LabOrderService {
  private readonly logger = new Logger(LabOrderService.name);

  constructor(
    @InjectRepository(AncillaryOrderEntity) private readonly orders: Repository<AncillaryOrderEntity>,
    @InjectRepository(PatientEntity) private readonly patients: Repository<PatientEntity>,
    @InjectRepository(LabOrderItemEntity) private readonly items: Repository<LabOrderItemEntity>,
    @InjectRepository(LabSpecimenEntity) private readonly specimens: Repository<LabSpecimenEntity>,
    @InjectRepository(LabResultValueEntity) private readonly results: Repository<LabResultValueEntity>,
    @InjectRepository(LabTestEntity) private readonly tests: Repository<LabTestEntity>,
    private readonly catalog: LabCatalogService,
    private readonly ordersService: OrdersService,
    private readonly patientResolver: PatientResolverService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
  ) {}

  // ─── Helpers ───────────────────────────────────────────────────────────────

  async ownOrder(scope: LabScope, orderId: string): Promise<AncillaryOrderEntity> {
    const clinicId = scope.clinicId;
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.LAB || order.destinationClinicId !== clinicId) {
      throw new NotFoundException('Lab request not found');
    }
    // Branch scoping: a request handled by another branch is not visible here.
    if (scope.branchId && order.destinationBranchId && order.destinationBranchId !== scope.branchId) {
      throw new NotFoundException('Lab request not found');
    }
    return order;
  }

  private async patientsById(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    const rows = unique.length ? await this.patients.find({ where: { id: In(unique) } }) : [];
    return new Map(rows.map((p) => [p.id, p]));
  }

  private patientView(p: PatientEntity | undefined) {
    if (!p) return null;
    return {
      id: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      dateOfBirth: p.dateOfBirth ?? null,
      gender: p.gender ?? null,
      phoneNumber: p.phoneNumber ?? null,
    };
  }

  private async linkPatient(patientId: string, clinicId: string, branchId?: string | null) {
    await this.dataSource
      .query(
        `INSERT INTO patient_clinic (patient_id, branch_id)
         SELECT $1, b.id FROM clinic_branch b WHERE b.clinic_id = $2
          ORDER BY (b.id = $3::uuid) DESC NULLS LAST, b."isMainBranch" DESC, b."createdAt" ASC LIMIT 1
         ON CONFLICT (patient_id, branch_id) DO NOTHING`,
        [patientId, clinicId, branchId ?? null],
      )
      .catch((e: any) => this.logger.warn(`patient link failed: ${e?.message}`));
  }

  private async moveTo(order: AncillaryOrderEntity, status: ancillary_order_status, userId: string) {
    if (order.status === status) return;
    await this.ordersService.updateOrderStatus(order.id, status, userId);
    order.status = status;
  }

  // ─── Inbox & dashboard ─────────────────────────────────────────────────────

  async inbox(scope: LabScope, filter: { status?: string } = {}) {
    const clinicId = scope.clinicId;
    const statuses = filter.status ? [filter.status] : OPEN_STATUSES;
    const rows: any[] = await this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.priority, o.is_stat AS "isStat",
              o.created_at AS "createdAt", o.patient_id AS "patientId", o.destination_mode AS "destinationMode",
              o.clinical_indication AS "clinicalIndication",
              o.external_referring_doctor_name AS "externalDoctor",
              u."firstName" AS "doctorFirstName", u."lastName" AS "doctorLastName",
              oc.name AS "orderingFacility",
              d."requestedTests" AS "requestedTests",
              (SELECT count(*)::int FROM lab_order_item i WHERE i.order_id = o.id AND i.status <> 'CANCELLED') AS "itemCount",
              (SELECT count(*)::int FROM lab_order_item i WHERE i.order_id = o.id AND i.status IN ('TECH_VALIDATED', 'BIO_VALIDATED')) AS "validatedCount",
              (SELECT count(*)::int FROM lab_specimen s WHERE s.order_id = o.id AND s.status = 'PENDING') AS "pendingSpecimens"
         FROM ancillary_order o
         LEFT JOIN "user" u ON u.id = o.requester_id AND o.destination_mode::text <> 'INTERNAL'
         LEFT JOIN clinic oc ON oc.id = COALESCE(o.ordering_clinic_id, o.clinic_id) AND oc.id <> $1
         LEFT JOIN lab_order_detail d ON d.order_id = o.id
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1 AND o.status::text = ANY($2)
          AND (o.destination_branch_id IS NULL OR $3::uuid IS NULL OR o.destination_branch_id = $3::uuid)
        ORDER BY (o.priority::text <> 'ROUTINE') DESC, o.created_at DESC
        LIMIT 300`,
      [clinicId, statuses, scope.branchId],
    );
    const byId = await this.patientsById(rows.map((r) => r.patientId));
    return rows.map((r) => ({
      ...r,
      patient: this.patientView(byId.get(r.patientId)),
      requestingDoctor:
        [r.doctorFirstName, r.doctorLastName].filter(Boolean).join(' ') || r.externalDoctor || null,
      requestedTests: (r.requestedTests ?? []).map((t: any) => t?.testName ?? t?.name ?? String(t)),
    }));
  }

  async dashboard(scope: LabScope) {
    const clinicId = scope.clinicId;
    const [counts] = await this.dataSource.query(
      `SELECT
         (SELECT count(*)::int FROM ancillary_order o WHERE o.type = 'LAB' AND o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND o.status::text IN ('SUBMITTED', 'SCHEDULED')) AS "toReceive",
         (SELECT count(*)::int FROM lab_specimen s JOIN ancillary_order o ON o.id = s.order_id WHERE s.clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND s.status = 'PENDING') AS "toCollect",
         (SELECT count(*)::int FROM lab_order_item i JOIN ancillary_order o ON o.id = i.order_id
            WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND i.status = 'COLLECTED') AS "toAnalyse",
         (SELECT count(*)::int FROM lab_order_item i JOIN ancillary_order o ON o.id = i.order_id
            WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND i.status = 'IN_ANALYSIS') AS "toValidate",
         (SELECT count(*)::int FROM lab_order_item i JOIN ancillary_order o ON o.id = i.order_id
            WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND i.status = 'TECH_VALIDATED') AS "toSign",
         (SELECT count(*)::int FROM lab_result_value v JOIN lab_order_item i ON i.id = v.order_item_id
            JOIN ancillary_order o ON o.id = i.order_id
            WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND v.tech_validated_at >= date_trunc('day', now())) AS "validatedToday",
         (SELECT count(*)::int FROM lab_result_value v JOIN lab_order_item i ON i.id = v.order_item_id
            JOIN ancillary_order o ON o.id = i.order_id
            WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND v.flag IN ('LL', 'HH') AND v.entered_at >= date_trunc('day', now())) AS "criticalToday",
         (SELECT count(*)::int FROM lab_result_value v JOIN lab_order_item i ON i.id = v.order_item_id
            JOIN ancillary_order o ON o.id = i.order_id
            WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND v.critical_notified_at IS NOT NULL
              AND v.critical_acked_at IS NULL AND v.critical_notified_at < now() - interval '30 minutes') AS "criticalUnacked"`,
      [clinicId, scope.branchId],
    );
    const catalogSize = (await this.catalog.list(clinicId)).length;
    return { ...counts, catalogSize };
  }

  // ─── Requests from any doctor (paper, patient, another lab) ────────────────

  /**
   * Reception looks for a patient's open lab requests from any doctor: by
   * the code on the paper (accession number or QR) or by the patient (phone,
   * full name, birth date). Names and phones are encrypted, so the match is
   * done after decryption.
   */
  async findRequests(scope: LabScope, q: { code?: string; phone?: string; name?: string; birthDate?: string }) {
    const clinicId = scope.clinicId;
    const code = String(q.code || '').trim();
    const phone = String(q.phone || '');
    const name = String(q.name || '').trim();
    const birth = String(q.birthDate || '').trim();
    const where = [
      `o.type = 'LAB'`,
      `o.status::text IN ('SUBMITTED', 'SCHEDULED')`,
      `o.destination_mode::text = ANY($1)`,
      `o.created_at > now() - interval '180 days'`,
    ];
    const params: any[] = [MOVABLE_MODES];
    let match: ((p: any) => boolean) | null = null;
    if (code) {
      if (code.length > 100) throw new BadRequestException('Invalid code');
      params.push(code);
      where.push(`(upper(o.accession_number) = upper($2) OR lower(o.external_qr_token) = lower($2) OR lower(o.qr_token) = lower($2))`);
    } else {
      const byPhone = phoneKey(phone).length >= 8;
      const byName = isFullNameQuery(name);
      if (!byPhone && !byName) {
        throw new BadRequestException('Give the code on the request, the patient phone number, or the patient full name');
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(birth)) {
        params.push(birth);
        where.push(`p."dateOfBirth"::date = $${params.length}::date`);
      }
      match = (p: any) =>
        (!byPhone || matchesPhone(phone, p?.phoneNumber)) &&
        (!byName || matchesFullName(name, p?.firstName, p?.lastName));
    }
    const raw: any[] = await this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.priority, o.created_at AS "createdAt",
              o.patient_id AS "patientId", o.destination_clinic_id AS "destinationClinicId",
              o.clinical_indication AS "clinicalIndication",
              u."firstName" AS "doctorFirstName", u."lastName" AS "doctorLastName",
              oc.name AS "orderingFacility", dc.name AS "destinationFacility",
              d."requestedTests" AS "requestedTests"
         FROM ancillary_order o
         JOIN patient p ON p.id = o.patient_id
         LEFT JOIN "user" u ON u.id = o.requester_id
         LEFT JOIN clinic oc ON oc.id = COALESCE(o.ordering_clinic_id, o.clinic_id)
         LEFT JOIN clinic dc ON dc.id = o.destination_clinic_id
         LEFT JOIN lab_order_detail d ON d.order_id = o.id
        WHERE ${where.join(' AND ')}
        ORDER BY o.created_at DESC
        LIMIT ${code ? 50 : 3000}`,
      params,
    );
    const byId = await this.patientsById(raw.map((r) => r.patientId));
    return raw
      .filter((r) => !match || match(byId.get(r.patientId)))
      .slice(0, 20)
      .map((r) => {
        const p = byId.get(r.patientId);
        return {
          id: r.id,
          accessionNumber: r.accessionNumber,
          status: r.status,
          priority: r.priority,
          createdAt: r.createdAt,
          clinicalIndication: r.clinicalIndication,
          requestedTests: (r.requestedTests ?? []).map((t: any) => t?.testName ?? t?.name ?? String(t)),
          patient: p
            ? {
                id: p.id,
                firstName: p.firstName,
                lastName: p.lastName,
                birthYear: p.dateOfBirth ? new Date(p.dateOfBirth).getFullYear() : null,
              }
            : null,
          requestingDoctor: [r.doctorFirstName, r.doctorLastName].filter(Boolean).join(' ') || null,
          orderingFacility: r.orderingFacility,
          sentTo: r.destinationFacility,
          alreadyHere: r.destinationClinicId === clinicId,
        };
      });
  }

  /** This lab takes a request over (refused once another lab has started it). */
  async takeOver(scope: LabScope, orderId: string, userId: string) {
    const clinicId = scope.clinicId;
    const order = await this.orders.findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.LAB) throw new NotFoundException('Request not found');
    if (order.destinationClinicId === clinicId) return { id: order.id };
    if (!MOVABLE_MODES.includes(order.destinationMode as string)) {
      throw new BadRequestException('This request belongs to the lab that created it');
    }
    if (![ancillary_order_status.SUBMITTED, ancillary_order_status.SCHEDULED].includes(order.status)) {
      throw new BadRequestException('Another lab has already started this request');
    }
    const previous = order.destinationClinicId;
    await this.orders.update(order.id, {
      destinationClinicId: clinicId,
      destinationBranchId: scope.branchId,
      destinationMode: destination_mode.SHIFFA_LAB,
      status: ancillary_order_status.SUBMITTED,
      scheduledFor: null,
    } as any);
    await this.linkPatient(order.patientId, clinicId, scope.branchId);

    const [lab] = await this.dataSource.query('SELECT name FROM clinic WHERE id = $1', [clinicId]);
    const staff: Array<{ user_id: string }> = previous
      ? await this.dataSource
          .query(`SELECT DISTINCT user_id FROM clinic_staff WHERE clinic_id = $1 AND status = 'ACTIVE' LIMIT 50`, [previous])
          .catch(() => [])
      : [];
    const recipientIds = [...new Set([order.requesterId, ...staff.map((s) => s.user_id)].filter(Boolean))];
    if (recipientIds.length) {
      this.events.emit('order.transferred', {
        eventName: 'order.transferred',
        orderId: order.id,
        recipientIds,
        channels: [NotificationChannel.IN_APP],
        context: {
          orderDescription: `L'analyse ${order.accessionNumber} sera réalisée à ${lab?.name ?? 'un autre laboratoire'}.`,
          accessionNumber: order.accessionNumber,
          centerName: lab?.name,
        },
        data: { orderId: order.id },
      });
    }
    this.logger.log(`Lab request ${order.accessionNumber} taken over by ${clinicId} (was ${previous ?? 'paper'})`);
    return { id: order.id };
  }

  // ─── Walk-in & receive ─────────────────────────────────────────────────────

  /** A patient walks in (paper prescription or no prescription). */
  async createWalkIn(scope: LabScope, userId: string, dto: WalkInDto) {
    const clinicId = scope.clinicId;
    if (!dto.patientId && !(dto.firstName?.trim() && dto.lastName?.trim())) {
      throw new BadRequestException('Patient first and last name are required');
    }
    // Validate the tests before creating anything.
    await this.catalog.expand(clinicId, dto.catalogItemIds);
    // An existing patient (opened from the lab's patient list) must already be one of this
    // lab's patients: never let an id typed by hand attach an order to someone else.
    if (dto.patientId) {
      const [link] = await this.dataSource.query(
        `SELECT 1 FROM patient_clinic pc JOIN clinic_branch b ON b.id = pc.branch_id
          WHERE pc.patient_id = $1 AND b.clinic_id = $2 LIMIT 1`,
        [dto.patientId, clinicId],
      );
      if (!link) throw new ForbiddenException('This patient is not registered with this laboratory');
    }

    const { patient } = await this.patientResolver.resolveOrCreate({
      patientId: dto.patientId ?? null,
      clinicId,
      branchId: scope.branchId,
      firstName: dto.firstName ?? null,
      lastName: dto.lastName ?? null,
      phone: dto.phone ?? null,
      birthDate: dto.birthDate ?? null,
    });
    if (dto.gender && !patient.gender && ['MALE', 'FEMALE'].includes(dto.gender)) {
      patient.gender = dto.gender as gender_type;
      await this.patients.save(patient);
    }
    if (dto.birthDate && !patient.dateOfBirth) {
      (patient as any).dateOfBirth = dto.birthDate;
      await this.patients.save(patient);
    }

    const priority = (['ROUTINE', 'URGENT', 'STAT'].includes(dto.priority ?? '') ? dto.priority : 'ROUTINE') as any;
    const order = await this.ordersService.createOrder(
      {
        type: ancillary_order_type.LAB,
        patientId: patient.id,
        clinicId,
        branchId: scope.branchId,
        destinationClinicId: clinicId,
        destinationBranchId: scope.branchId,
        destinationMode: destination_mode.INTERNAL,
        priority: priority as order_priority,
        isStat: priority === 'STAT',
        requesterId: userId,
        externalReferringDoctorName: dto.prescriberName?.trim() || null,
        clinicalIndication: dto.clinicalIndication?.trim() || null,
      } as any,
      { requestedTests: [] },
      { notifyFacility: false }, // registered by the lab's own desk
    );
    await this.receive(scope, order.id, userId, dto.catalogItemIds);
    return this.orderDetail(scope, order.id);
  }

  /**
   * Accept a request: the tests the lab will run (chosen from its catalog,
   * suggested from the doctor's wording) and one tube per tube type.
   * Can be called again to add tests to an open order.
   */
  async receive(scope: LabScope, orderId: string, userId: string, catalogItemIds: string[]) {
    const clinicId = scope.clinicId;
    const order = await this.ownOrder(scope, orderId);
    if (!['SUBMITTED', 'SCHEDULED', 'RECEIVED', 'IN_PROGRESS'].includes(order.status)) {
      throw new BadRequestException('This request can no longer be changed');
    }
    const expanded = await this.catalog.expand(clinicId, catalogItemIds);
    const existing = await this.items.find({ where: { orderId } });
    const have = new Set(existing.map((i) => i.testId));
    const fresh = expanded.filter((e) => !have.has(e.test.id));
    if (!fresh.length && existing.length) return this.orderDetail(scope, orderId);

    await this.dataSource.transaction(async (m) => {
      // Reuse a pending tube of the same type, else create one.
      const tubes = await m.find(LabSpecimenEntity, { where: { orderId, status: 'PENDING' } });
      const byKey = new Map(tubes.map((s) => [tubeKey(s.tube, s.specimenType), s]));
      let sort = existing.length;
      for (const e of fresh) {
        const key = tubeKey(e.test.tube, e.test.specimenType);
        let tube = byKey.get(key);
        if (!tube) {
          tube = await this.newSpecimen(m, clinicId, orderId, e.test.tube, e.test.specimenType);
          byKey.set(key, tube);
        }
        await m.save(
          m.create(LabOrderItemEntity, {
            orderId,
            testId: e.test.id,
            panelId: e.panelId,
            catalogItemId: e.catalogItemId,
            specimenId: tube.id,
            status: 'ORDERED',
            price: String(e.price),
            sort: sort++,
          }),
        );
      }
    });

    // A request created in the lab (walk-in) has no prescriber wording: write what the lab
    // runs, so every other reader (doctor's orders tab, printed order, tracking page) sees it.
    await this.dataSource.query(
      `UPDATE lab_order_detail d
          SET "requestedTests" = (
            SELECT coalesce(jsonb_agg(jsonb_build_object('testName', coalesce(p.name_fr, t.name_fr), 'code', coalesce(p.code, t.code), 'testCode', coalesce(p.code, t.code))), '[]'::jsonb)
              FROM lab_catalog_item ci
              LEFT JOIN lab_panel p ON p.id = ci.panel_id
              LEFT JOIN lab_test t ON t.id = ci.test_id
             WHERE ci.id IN (SELECT DISTINCT catalog_item_id FROM lab_order_item WHERE order_id = $1 AND status <> 'CANCELLED'))
        WHERE d.order_id = $1 AND (d."requestedTests" IS NULL OR jsonb_array_length(d."requestedTests"::jsonb) = 0)`,
      [orderId],
    );

    // The branch that receives a request handles it from now on.
    if (!order.destinationBranchId && scope.branchId) {
      await this.orders.update(order.id, { destinationBranchId: scope.branchId } as any);
      order.destinationBranchId = scope.branchId;
    }
    if (order.status === ancillary_order_status.SUBMITTED || order.status === ancillary_order_status.SCHEDULED) {
      await this.moveTo(order, ancillary_order_status.RECEIVED, userId);
    }
    await this.linkPatient(order.patientId, clinicId, order.destinationBranchId);
    return this.orderDetail(scope, orderId);
  }

  private async newSpecimen(m: any, clinicId: string, orderId: string, tube: string, specimenType: string) {
    const [{ n }] = await m.query(
      `SELECT count(*)::int AS n FROM lab_specimen WHERE clinic_id = $1 AND created_at >= date_trunc('day', now())`,
      [clinicId],
    );
    for (let attempt = 1; attempt <= 20; attempt++) {
      const barcode = specimenBarcode(new Date(), n + attempt);
      const clash = await m.query(`SELECT 1 FROM lab_specimen WHERE clinic_id = $1 AND barcode = $2`, [clinicId, barcode]);
      if (clash.length) continue;
      return m.save(m.create(LabSpecimenEntity, { orderId, clinicId, barcode, tube, specimenType, status: 'PENDING' }));
    }
    throw new BadRequestException('Could not allocate a tube barcode, try again');
  }

  // ─── Specimens ─────────────────────────────────────────────────────────────

  async pendingSpecimens(scope: LabScope) {
    const clinicId = scope.clinicId;
    const rows: any[] = await this.dataSource.query(
      `SELECT s.id, s.barcode, s.tube, s.specimen_type AS "specimenType", s.created_at AS "createdAt",
              o.id AS "orderId", o.accession_number AS "accessionNumber", o.priority, o.patient_id AS "patientId",
              (SELECT array_agg(t.code ORDER BY i.sort) FROM lab_order_item i JOIN lab_test t ON t.id = i.test_id
                WHERE i.specimen_id = s.id AND i.status <> 'CANCELLED') AS tests,
              (SELECT bool_or(t.fasting) FROM lab_order_item i JOIN lab_test t ON t.id = i.test_id
                WHERE i.specimen_id = s.id) AS fasting
         FROM lab_specimen s JOIN ancillary_order o ON o.id = s.order_id
        WHERE s.clinic_id = $1 AND s.status = 'PENDING' AND o.status::text NOT IN ('CANCELLED', 'REJECTED')
          AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid)
        ORDER BY (o.priority::text <> 'ROUTINE') DESC, s.created_at ASC
        LIMIT 300`,
      [clinicId, scope.branchId],
    );
    const byId = await this.patientsById(rows.map((r) => r.patientId));
    return rows.map((r) => ({ ...r, tests: r.tests ?? [], patient: this.patientView(byId.get(r.patientId)) }));
  }

  private async ownSpecimen(scope: LabScope, specimenId: string) {
    const clinicId = scope.clinicId;
    const s = await this.specimens.findOne({ where: { id: specimenId, clinicId } });
    if (!s) throw new NotFoundException('Tube not found');
    await this.ownOrder(scope, s.orderId); // branch scoping
    return s;
  }

  async collect(scope: LabScope, specimenId: string, userId: string) {
    const clinicId = scope.clinicId;
    const s = await this.ownSpecimen(scope, specimenId);
    if (s.status === 'REJECTED') throw new BadRequestException('This tube was rejected');
    if (s.status !== 'COLLECTED') {
      s.status = 'COLLECTED';
      s.collectedAt = new Date();
      s.collectedBy = userId;
      await this.specimens.save(s);
      await this.items.update({ specimenId: s.id, status: 'ORDERED' }, { status: 'COLLECTED' });
    }
    const order = await this.ownOrder(scope, s.orderId);
    if (order.status === ancillary_order_status.RECEIVED) {
      await this.moveTo(order, ancillary_order_status.IN_PROGRESS, userId);
    }
    return s;
  }

  /** Haemolysed, clotted, wrong tube…: the tube is replaced by a new one to collect. */
  async reject(scope: LabScope, specimenId: string, reason: string) {
    const clinicId = scope.clinicId;
    const s = await this.ownSpecimen(scope, specimenId);
    if (!reason?.trim()) throw new BadRequestException('Give the reason');
    if (s.status === 'REJECTED') return s;
    return this.dataSource.transaction(async (m) => {
      s.status = 'REJECTED';
      s.rejectionReason = reason.trim().slice(0, 300);
      await m.save(s);
      const replacement = await this.newSpecimen(m, clinicId, s.orderId, s.tube, s.specimenType);
      await m.update(
        LabOrderItemEntity,
        { specimenId: s.id, status: In(['ORDERED', 'COLLECTED', 'IN_ANALYSIS']) },
        { specimenId: replacement.id, status: 'ORDERED' },
      );
      return replacement;
    });
  }

  /** Tubes to print labels for (all of an order, or the given ones). */
  async labelData(scope: LabScope, orderId: string, specimenIds?: string[]) {
    const clinicId = scope.clinicId;
    const order = await this.ownOrder(scope, orderId);
    const where: any = { orderId, clinicId };
    if (specimenIds?.length) where.id = In(specimenIds);
    const tubes = (await this.specimens.find({ where, order: { createdAt: 'ASC' } })).filter((s) => s.status !== 'REJECTED');
    const patient = await this.patients.findOne({ where: { id: order.patientId } });
    const itemRows: any[] = await this.dataSource.query(
      `SELECT i.specimen_id AS "specimenId", t.code FROM lab_order_item i JOIN lab_test t ON t.id = i.test_id
        WHERE i.order_id = $1 AND i.status <> 'CANCELLED' ORDER BY i.sort`,
      [orderId],
    );
    return tubes.map((s) => ({
      barcode: s.barcode,
      tube: s.tube,
      accessionNumber: order.accessionNumber,
      patientName: `${patient?.lastName ?? ''} ${patient?.firstName ?? ''}`.trim(),
      birthDate: patient?.dateOfBirth ? String(patient.dateOfBirth).slice(0, 10) : null,
      tests: itemRows.filter((r) => r.specimenId === s.id).map((r) => r.code),
    }));
  }

  // ─── Worklist ──────────────────────────────────────────────────────────────

  async worklist(scope: LabScope, section?: string) {
    const clinicId = scope.clinicId;
    const params: any[] = [clinicId, scope.branchId];
    let sectionSql = '';
    if (section) {
      params.push(section);
      sectionSql = `AND t.section = $3`;
    }
    const rows: any[] = await this.dataSource.query(
      `SELECT i.id, i.status, i.order_id AS "orderId", t.code, t.name_fr AS name, t.section, t.unit,
              t.result_type AS "resultType",
              o.accession_number AS "accessionNumber", o.priority, o.patient_id AS "patientId",
              s.barcode, s.collected_at AS "collectedAt",
              v.value_num AS "valueNum", v.value_text AS "valueText", v.flag
         FROM lab_order_item i
         JOIN lab_test t ON t.id = i.test_id
         JOIN ancillary_order o ON o.id = i.order_id
         LEFT JOIN lab_specimen s ON s.id = i.specimen_id
         LEFT JOIN lab_result_value v ON v.order_item_id = i.id
        WHERE o.destination_clinic_id = $1 AND (o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid) AND i.status IN ('COLLECTED', 'IN_ANALYSIS') ${sectionSql}
        ORDER BY (o.priority::text <> 'ROUTINE') DESC, s.collected_at ASC NULLS LAST, i.sort
        LIMIT 1000`,
      params,
    );
    const byId = await this.patientsById(rows.map((r) => r.patientId));
    const orders = new Map<string, any>();
    for (const r of rows) {
      if (!orders.has(r.orderId)) {
        orders.set(r.orderId, {
          orderId: r.orderId,
          accessionNumber: r.accessionNumber,
          priority: r.priority,
          collectedAt: r.collectedAt,
          patient: this.patientView(byId.get(r.patientId)),
          items: [],
        });
      }
      orders.get(r.orderId).items.push({
        id: r.id,
        code: r.code,
        name: r.name,
        section: r.section,
        status: r.status,
        barcode: r.barcode,
        hasValue: r.valueNum !== null || r.valueText !== null,
        flag: r.flag ?? null,
      });
    }
    return [...orders.values()];
  }

  // ─── Order detail & results ────────────────────────────────────────────────

  async orderDetail(scope: LabScope, orderId: string) {
    const clinicId = scope.clinicId;
    const order = await this.ownOrder(scope, orderId);
    const patient = await this.patients.findOne({ where: { id: order.patientId } });
    const [meta] = await this.dataSource.query(
      `SELECT u."firstName" AS "doctorFirstName", u."lastName" AS "doctorLastName", oc.name AS "orderingFacility",
              d."requestedTests" AS "requestedTests", d.fasting_required AS "fastingRequired"
         FROM ancillary_order o
         LEFT JOIN "user" u ON u.id = o.requester_id AND o.destination_mode::text <> 'INTERNAL'
         LEFT JOIN clinic oc ON oc.id = COALESCE(o.ordering_clinic_id, o.clinic_id) AND oc.id <> $2
         LEFT JOIN lab_order_detail d ON d.order_id = o.id
        WHERE o.id = $1`,
      [orderId, clinicId],
    );
    const items = await this.items.find({ where: { orderId }, relations: ['test'], order: { sort: 'ASC' } });
    const tubes = await this.specimens.find({ where: { orderId }, order: { createdAt: 'ASC' } });
    const values = items.length ? await this.results.find({ where: { orderItemId: In(items.map((i) => i.id)) } }) : [];
    const valueByItem = new Map(values.map((v) => [v.orderItemId, v]));
    const rangesByTest = await this.catalog.rangesFor(items.map((i) => i.testId), clinicId);
    const sex = sexOf(patient?.gender);
    const age = ageInDays(patient?.dateOfBirth ?? null);

    const panelNames = new Map<string, string>();
    const panelIds = [...new Set(items.map((i) => i.panelId).filter(Boolean))] as string[];
    if (panelIds.length) {
      const rows = await this.dataSource.query(`SELECT id, name_fr FROM lab_panel WHERE id = ANY($1::uuid[])`, [panelIds]);
      rows.forEach((r: any) => panelNames.set(r.id, r.name_fr));
    }

    return {
      id: order.id,
      accessionNumber: order.accessionNumber,
      status: order.status,
      priority: order.priority,
      createdAt: order.createdAt,
      clinicalIndication: order.clinicalIndication,
      destinationMode: order.destinationMode,
      requestingDoctor:
        [meta?.doctorFirstName, meta?.doctorLastName].filter(Boolean).join(' ') ||
        order.externalReferringDoctorName ||
        null,
      orderingFacility: meta?.orderingFacility ?? null,
      requestedTests: (meta?.requestedTests ?? []).map((t: any) => t?.testName ?? t?.name ?? String(t)),
      patient: this.patientView(patient ?? undefined),
      specimens: tubes.map((s) => ({
        id: s.id,
        barcode: s.barcode,
        tube: s.tube,
        specimenType: s.specimenType,
        status: s.status,
        collectedAt: s.collectedAt,
        rejectionReason: s.rejectionReason,
      })),
      items: items.map((i) => {
        const t = i.test!;
        const v = valueByItem.get(i.id);
        const range = pickRange(rangesByTest.get(i.testId) ?? [], sex, age, clinicId);
        return {
          id: i.id,
          status: i.status,
          specimenId: i.specimenId,
          panel: i.panelId ? panelNames.get(i.panelId) ?? null : null,
          price: Number(i.price),
          test: {
            id: t.id,
            code: t.code,
            name: t.nameFr,
            nameEn: t.nameEn,
            nameAr: t.nameAr,
            section: t.section,
            unit: t.unit,
            resultType: t.resultType,
            choices: t.choices,
            decimals: t.decimals,
            fasting: t.fasting,
          },
          range: range
            ? {
                low: range.low != null ? Number(range.low) : null,
                high: range.high != null ? Number(range.high) : null,
                criticalLow: range.criticalLow != null ? Number(range.criticalLow) : null,
                criticalHigh: range.criticalHigh != null ? Number(range.criticalHigh) : null,
                text: range.text ?? null,
              }
            : null,
          result: v
            ? {
                value: v.valueNum !== null ? Number(v.valueNum) : v.valueText,
                flag: v.flag,
                deltaFlag: v.deltaFlag,
                previousValue: v.previousValue !== null ? Number(v.previousValue) : null,
                previousAt: v.previousAt,
                comment: v.comment,
                enteredAt: v.enteredAt,
                techValidatedAt: v.techValidatedAt,
                version: v.version,
              }
            : null,
        };
      }),
    };
  }

  /**
   * Enter or correct results. The server sets the flag from the range that
   * fits the patient, runs the delta check and recomputes calculated tests.
   * A corrected value loses its technical validation.
   */
  /**
   * The patient's sex was unknown (sex-specific reference ranges not applied): set it once,
   * then re-flag the values not yet validated. A known sex is never overwritten here.
   */
  async setPatientSex(scope: LabScope, orderId: string, userId: string, gender: 'MALE' | 'FEMALE') {
    const order = await this.ownOrder(scope, orderId);
    const patient = await this.patients.findOne({ where: { id: order.patientId } });
    if (!patient) throw new NotFoundException('Patient not found');
    if (patient.gender && patient.gender !== gender) {
      throw new BadRequestException('The patient sex is already recorded');
    }
    if (!patient.gender) {
      patient.gender = gender as gender_type;
      await this.patients.save(patient);
    }
    if (['RECEIVED', 'IN_PROGRESS'].includes(order.status)) {
      const items = await this.items.find({ where: { orderId }, relations: ['test'] });
      const open = items.filter((i) => ['COLLECTED', 'IN_ANALYSIS'].includes(i.status) && i.test?.resultType !== 'CALCULATED');
      const values = await this.results.find({ where: { orderItemId: In(open.map((i) => i.id)) } });
      const inputs = values
        .filter((v) => v.valueNum !== null || v.valueText)
        .map((v) => ({ itemId: v.orderItemId, value: v.valueNum !== null ? String(v.valueNum) : v.valueText, comment: (v as any).comment ?? null }));
      if (inputs.length) return this.saveResults(scope, orderId, userId, inputs as any);
    }
    return this.orderDetail(scope, orderId);
  }

  async saveResults(scope: LabScope, orderId: string, userId: string, inputs: ResultInput[]) {
    const clinicId = scope.clinicId;
    const order = await this.ownOrder(scope, orderId);
    if (!['RECEIVED', 'IN_PROGRESS'].includes(order.status)) {
      throw new BadRequestException('Results can no longer be changed on this request');
    }
    const items = await this.items.find({ where: { orderId }, relations: ['test'] });
    const byId = new Map(items.map((i) => [i.id, i]));
    const patient = await this.patients.findOne({ where: { id: order.patientId } });
    const sex = sexOf(patient?.gender);
    const age = ageInDays(patient?.dateOfBirth ?? null);
    const rangesByTest = await this.catalog.rangesFor(items.map((i) => i.testId), clinicId);

    for (const input of inputs ?? []) {
      const item = byId.get(input.itemId);
      if (!item) throw new BadRequestException('Unknown test on this request');
      if (item.test!.resultType === 'CALCULATED') continue; // computed below
      if (item.status === 'BIO_VALIDATED' || item.status === 'CANCELLED') {
        throw new BadRequestException(`${item.test!.code}: already validated by the biologist`);
      }
      if (item.status === 'ORDERED') {
        throw new BadRequestException(`${item.test!.code}: the tube has not been collected yet`);
      }
      await this.writeValue(order, item, input.value, input.comment ?? null, userId, rangesByTest, sex, age, clinicId);
    }

    // Calculated tests (DFG, LDL…) from the values now on the order.
    const calculated = items.filter((i) => i.test!.resultType === 'CALCULATED' && i.status !== 'BIO_VALIDATED');
    if (calculated.length) {
      const all = await this.results.find({ where: { orderItemId: In(items.map((i) => i.id)) } });
      const values: Record<string, number | null> = {};
      for (const v of all) {
        const code = items.find((i) => i.id === v.orderItemId)?.test?.code;
        if (code) values[code] = v.valueNum !== null ? Number(v.valueNum) : null;
      }
      for (const item of calculated) {
        if (item.status === 'ORDERED') continue;
        const v = computeFormula(item.test!.formula, { values, sex, ageYears: ageInYears(patient?.dateOfBirth ?? null) });
        const existing = all.find((r) => r.orderItemId === item.id);
        const current = existing?.valueNum != null ? Number(existing.valueNum) : null;
        const next = v === null ? null : roundTo(v, item.test!.decimals);
        if (next === current) continue;
        if (next === null && !existing) continue;
        await this.writeValue(order, item, next, null, userId, rangesByTest, sex, age, clinicId);
      }
    }
    return this.orderDetail(scope, orderId);
  }

  private async writeValue(
    order: AncillaryOrderEntity,
    item: LabOrderItemEntity,
    raw: string | number | null,
    comment: string | null,
    userId: string,
    rangesByTest: Map<string, any[]>,
    sex: ReturnType<typeof sexOf>,
    age: number | null,
    clinicId: string,
  ) {
    const t = item.test!;
    const range = pickRange(rangesByTest.get(t.id) ?? [], sex, age, clinicId);
    let valueNum: number | null = null;
    let valueText: string | null = null;
    let flag: LabFlag = 'N';

    const empty = raw === null || raw === undefined || String(raw).trim() === '';
    if (!empty) {
      if (t.resultType === 'NUMERIC' || t.resultType === 'CALCULATED') {
        const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.').trim());
        if (!Number.isFinite(n)) throw new BadRequestException(`${t.code}: a number is expected`);
        valueNum = roundTo(n, t.decimals);
        flag = numericFlag(valueNum, range);
      } else if (t.resultType === 'CHOICE') {
        valueText = String(raw).trim();
        if (t.choices?.length && !t.choices.some((c) => c.value === valueText)) {
          throw new BadRequestException(`${t.code}: choose one of the proposed answers`);
        }
        flag = choiceFlag(valueText, t.choices);
      } else {
        valueText = String(raw).trim().slice(0, 500);
      }
    }

    // Delta check against the patient's last validated value (another request).
    let previous: { value_num: string; tech_validated_at: Date } | undefined;
    if (valueNum !== null) {
      [previous] = await this.dataSource.query(
        `SELECT v.value_num, v.tech_validated_at FROM lab_result_value v
           JOIN lab_order_item i ON i.id = v.order_item_id
          WHERE v.patient_id = $1 AND v.test_id = $2 AND v.tech_validated_at IS NOT NULL
            AND v.value_num IS NOT NULL AND i.order_id <> $3
          ORDER BY v.tech_validated_at DESC LIMIT 1`,
        [order.patientId, t.id, order.id],
      );
    }
    const prevNum = previous ? Number(previous.value_num) : null;

    let row = await this.results.findOne({ where: { orderItemId: item.id } });
    const now = new Date();
    if (!row) {
      row = this.results.create({ orderItemId: item.id, patientId: order.patientId, testId: t.id, version: 1, history: [] });
    } else {
      const changed =
        String(row.valueNum ?? '') !== String(valueNum ?? '') || String(row.valueText ?? '') !== String(valueText ?? '');
      if (!changed && (comment ?? null) === (row.comment ?? null)) return;
      if (changed) row.version += 1;
    }
    row.valueNum = valueNum !== null ? String(valueNum) : null;
    row.valueText = valueText;
    row.unit = t.unit;
    row.refLow = range?.low != null ? String(range.low) : null;
    row.refHigh = range?.high != null ? String(range.high) : null;
    row.refText = range?.text ?? null;
    row.flag = empty ? 'N' : flag;
    row.deltaFlag = valueNum !== null && deltaExceeded(valueNum, prevNum, t.deltaPct !== null ? Number(t.deltaPct) : null);
    row.previousValue = prevNum !== null ? String(prevNum) : null;
    row.previousAt = previous?.tech_validated_at ?? null;
    row.comment = comment;
    row.enteredBy = userId;
    row.enteredAt = now;
    row.techValidatedBy = null;
    row.techValidatedAt = null;
    row.history = [
      ...(row.history ?? []),
      { value: valueNum !== null ? String(valueNum) : valueText, flag: row.flag, by: userId, at: now.toISOString() },
    ].slice(-20);
    await this.results.save(row);
    await this.items.update(item.id, { status: empty ? 'COLLECTED' : 'IN_ANALYSIS' });
  }

  /**
   * Technical validation by the technician. Critical values (LL / HH) alert
   * the prescriber right away (urgent in-app + SMS).
   */
  async techValidate(scope: LabScope, orderId: string, userId: string, itemIds?: string[]) {
    const clinicId = scope.clinicId;
    const order = await this.ownOrder(scope, orderId);
    const where: any = { orderId, status: 'IN_ANALYSIS' };
    if (itemIds?.length) where.id = In(itemIds);
    const items = await this.items.find({ where, relations: ['test'] });
    if (!items.length) throw new BadRequestException('Nothing to validate: enter the results first');
    // Internal quality control: a test whose latest control run was rejected
    // (Westgard) cannot be validated until a passing run is recorded.
    const blocked: Array<{ code: string; name: string }> = await this.dataSource
      .query(
        `SELECT DISTINCT t.code, m.name
           FROM lab_qc_material m
           JOIN lab_test t ON t.id = m.test_id
           JOIN LATERAL (SELECT rejected FROM lab_qc_run WHERE material_id = m.id ORDER BY run_at DESC LIMIT 1) r ON true
          WHERE m.clinic_id = $1 AND m.active = true AND r.rejected = true AND m.test_id = ANY($2::uuid[])`,
        [clinicId, items.map((i) => i.testId)],
      )
      .catch(() => []);
    if (blocked.length) {
      throw new BadRequestException({
        code: 'LAB_QC_FAILED',
        message: `Quality control rejected for ${blocked.map((b) => b.code).join(', ')}: run a passing control before validating`,
      });
    }
    const values = await this.results.find({ where: { orderItemId: In(items.map((i) => i.id)) } });
    const now = new Date();
    const critical: string[] = [];
    for (const v of values) {
      v.techValidatedBy = userId;
      v.techValidatedAt = now;
      if (isCritical(v.flag as LabFlag)) {
        if (!v.criticalNotifiedAt) v.criticalNotifiedAt = now;
        v.criticalAckedAt = null;
        v.criticalAckedBy = null;
        const it = items.find((i) => i.id === v.orderItemId);
        critical.push(`${it?.test?.nameFr ?? ''} ${v.valueNum ?? v.valueText ?? ''} ${v.unit ?? ''}`.trim());
      }
    }
    await this.results.save(values);
    await this.items.update({ id: In(values.map((v) => v.orderItemId)) }, { status: 'TECH_VALIDATED' });
    if (order.status === ancillary_order_status.RECEIVED) {
      await this.moveTo(order, ancillary_order_status.IN_PROGRESS, userId);
    }

    if (critical.length && order.requesterId && order.destinationMode !== destination_mode.INTERNAL) {
      this.events.emit(NOTIFICATION_EVENTS.ORDER_CRITICAL_FINDING, {
        eventName: NOTIFICATION_EVENTS.ORDER_CRITICAL_FINDING,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        recipientIds: [order.requesterId],
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        context: { orderDescription: `Valeur critique (${order.accessionNumber}) : ${critical.join(', ')}` },
        data: { orderId: order.id },
      });
    }
    return this.orderDetail(scope, orderId);
  }
}
