import { facilityPagePath } from 'src/common/utils/facility-page';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';
import { PatientResolverService } from 'src/patient/patient-resolver.service';
import { AvailabilityService } from 'src/working_hours/availability.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { RadiologyExamEntity } from './entity/radiology_exam.entity';
import { RadiologyExamScheduleEntity } from './entity/radiology_exam_schedule.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { attachPatientNames } from './patient-names';
import { OrdersService } from 'src/orders/orders.service';
import { PatientService } from 'src/patient/patient.service';
import { ClinicQueueService } from 'src/clinic_queue/clinic_queue.service';
import { QueueRepository } from 'src/clinic_queue/clinic_queue.repository';
import {
  ancillary_order_status,
  ancillary_order_type,
  destination_mode,
  notification_category,
  NotificationChannel,
  order_priority,
  queue_entry_type,
  queue_session_status,
  queue_ticket_status,
} from 'src/common/enum/all.enum';
import { BookExamDto, ReplaceScheduleDto, UpsertExamDto } from './dto/radiology-booking.dto';
import { CheckInPayment, RadiologyBillingService } from './radiology-billing.service';

export interface ExamSlot {
  start: string; // ISO
  end: string;
  available: number; // remaining places at that time
}

const ACTIVE_ORDER_STATUSES = [
  ancillary_order_status.SUBMITTED,
  ancillary_order_status.SCHEDULED,
  ancillary_order_status.RECEIVED,
  ancillary_order_status.IN_PROGRESS,
];

/** Local "YYYY-MM-DD" of a date (server time zone = the center's). */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function atLocal(day: string, hhmm: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi, 0, 0);
}

/**
 * Radiology department flow: catalog, department-owned booking, check-in
 * (room assignment + queue ticket + scanner worklist) and room queues.
 * Doctor appointments and doctor queues are not involved.
 */
@Injectable()
export class RadiologyBookingService {
  private readonly logger = new Logger(RadiologyBookingService.name);

  constructor(
    @InjectRepository(RadiologyExamEntity) private readonly examRepo: Repository<RadiologyExamEntity>,
    @InjectRepository(RadiologyExamScheduleEntity) private readonly scheduleRepo: Repository<RadiologyExamScheduleEntity>,
    @InjectRepository(AncillaryOrderEntity) private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(PatientEntity) private readonly patientRepo: Repository<PatientEntity>,
    private readonly orders: OrdersService,
    private readonly patients: PatientService,
    private readonly queue: ClinicQueueService,
    private readonly queueRepo: QueueRepository,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
    private readonly billingSvc: RadiologyBillingService,
    private readonly availability: AvailabilityService,
    private readonly patientResolver: PatientResolverService,
  ) {}

  // ─── Center ──────────────────────────────────────────────────────────────

  async getCenter(clinicId: string) {
    const rows = await this.dataSource.query(
      `SELECT c.id, c.name, c.facility_type AS "facilityType",
              (SELECT b.id FROM clinic_branch b WHERE b.clinic_id = c.id ORDER BY b."isMainBranch" DESC NULLS LAST LIMIT 1) AS "branchId",
              (p.facility_type = 'HOSPITAL') AS "inHospital"
       FROM clinic c LEFT JOIN clinic p ON p.id = c.parent_clinic_id WHERE c.id = $1`,
      [clinicId],
    );
    const c = rows?.[0];
    if (!c) throw new NotFoundException('Center not found');
    return c as { id: string; name: string; facilityType: string; branchId: string | null; inHospital: boolean };
  }

  /** Radiology centers taking online bookings (patient search). */
  /**
   * Radiology centers for the patient's "book an exam" search. Every active
   * center is returned (internal departments too) so a patient always finds the
   * one they look for; `onlineBooking` says whether it can be booked online
   * (bookable exams + opening hours), bookable centers first. Matching ignores
   * case and common French accents.
   */
  async searchCenters(q?: string) {
    const term = (q || '').trim().slice(0, 80);
    const rows: any[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.subdomain, b.id AS "branchId", b.address, b.commune, b.wilaya,
              p.name AS "parentName", p.subdomain AS "parentSubdomain",
              (p.facility_type IS DISTINCT FROM 'HOSPITAL'
               AND EXISTS (SELECT 1 FROM radiology_exam e WHERE e.clinic_id = c.id AND e.is_active AND e.online_bookable)
               AND EXISTS (SELECT 1 FROM radiology_exam_schedule s WHERE s.clinic_id = c.id)) AS "onlineBooking"
         FROM clinic c
         LEFT JOIN clinic p ON p.id = c.parent_clinic_id
         LEFT JOIN LATERAL (
           SELECT id, address, commune, wilaya FROM clinic_branch
            WHERE clinic_id = c.id ORDER BY "isMainBranch" DESC NULLS LAST LIMIT 1
         ) b ON true
        WHERE c.facility_type = 'RADIOLOGY'
          AND c."isActive" IS NOT FALSE
          AND ($1 = '' OR ${RadiologyBookingService.FOLD('c.name')} LIKE '%' || ${RadiologyBookingService.FOLD('$1')} || '%'
               OR ${RadiologyBookingService.FOLD('p.name')} LIKE '%' || ${RadiologyBookingService.FOLD('$1')} || '%'
               OR ${RadiologyBookingService.FOLD('b.commune')} LIKE '%' || ${RadiologyBookingService.FOLD('$1')} || '%'
               OR ${RadiologyBookingService.FOLD('b.wilaya')} LIKE '%' || ${RadiologyBookingService.FOLD('$1')} || '%')
        ORDER BY "onlineBooking" DESC, c.name ASC
        LIMIT 30`,
      [term],
    );
    return rows.map(({ subdomain, parentSubdomain, branchId, ...r }) => ({
      ...r,
      // Public page: a department lives under its parent's address
      pageUrl: facilityPagePath({ clinicId: r.id, branchId, subdomain, parentClinicId: r.parentName ? r.id : null, parentSubdomain }),
    }));
  }

  /** SQL: lower-case and strip common French accents (no unaccent extension needed). */
  static FOLD(expr: string): string {
    return `translate(lower(coalesce(${expr}, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')`;
  }

  /** Code printed after the ticket number: where the patient goes. */
  static destinationCode(modality?: string | null): string {
    return (
      {
        XRAY: 'RX', CT: 'SCAN', MRI: 'IRM', ULTRASOUND: 'ECHO', MAMMOGRAPHY: 'MAMMO',
        FLUOROSCOPY: 'RSCO', DEXA: 'DMO', PET: 'TEP', NUCLEAR: 'NUC', OTHER: 'IMG',
      } as Record<string, string>
    )[modality ?? ''] ?? 'IMG';
  }

  // ─── Exams ───────────────────────────────────────────────────────────────

  listExams(clinicId: string, onlyOnline = false) {
    return this.examRepo.find({
      where: { clinicId, isActive: true, ...(onlyOnline ? { onlineBookable: true } : {}) },
      order: { modality: 'ASC', name: 'ASC' },
    });
  }

  createExam(clinicId: string, dto: UpsertExamDto) {
    return this.examRepo.save(this.examRepo.create({ ...this.examFields(dto), clinicId }));
  }

  async updateExam(clinicId: string, examId: string, dto: Partial<UpsertExamDto>) {
    const exam = await this.getExam(clinicId, examId, true);
    Object.assign(exam, this.examFields(dto));
    return this.examRepo.save(exam);
  }

  async deactivateExam(clinicId: string, examId: string) {
    const exam = await this.getExam(clinicId, examId, true);
    await this.examRepo.update(exam.id, { isActive: false });
    return { ok: true };
  }

  private examFields(dto: Partial<UpsertExamDto>): Partial<RadiologyExamEntity> {
    const out: Partial<RadiologyExamEntity> = {};
    const keys: (keyof UpsertExamDto)[] = [
      'name', 'modality', 'code', 'bodyRegion', 'contrast', 'durationMin',
      'preparationText', 'price', 'onlineBookable', 'isActive',
    ];
    for (const k of keys) if (dto[k] !== undefined) (out as any)[k] = typeof dto[k] === 'string' ? (dto[k] as string).trim() : dto[k];
    return out;
  }

  async getExam(clinicId: string, examId: string, includeInactive = false) {
    const exam = await this.examRepo.findOne({
      where: { id: examId, clinicId, ...(includeInactive ? {} : { isActive: true }) },
    });
    if (!exam) throw new NotFoundException('Exam not found');
    return exam;
  }

  // ─── Department schedule ─────────────────────────────────────────────────

  getSchedule(clinicId: string) {
    return this.scheduleRepo.find({ where: { clinicId }, order: { modality: 'ASC', dayOfWeek: 'ASC', openTime: 'ASC' } });
  }

  async replaceSchedule(clinicId: string, dto: ReplaceScheduleDto) {
    for (const r of dto.rows) {
      if (r.openTime >= r.closeTime) {
        throw new BadRequestException(`Closing time must be after opening time (${r.modality}, day ${r.dayOfWeek})`);
      }
    }
    // Exam-specific hours: the exam must be one of this center's, of the same modality (machine).
    const examIds = [...new Set(dto.rows.map((r) => r.examId).filter((x): x is string => !!x))];
    if (examIds.length) {
      const exams = await this.examRepo.find({ where: examIds.map((id) => ({ id, clinicId })) });
      const byId = new Map(exams.map((e) => [e.id, e]));
      for (const r of dto.rows) {
        if (!r.examId) continue;
        const e = byId.get(r.examId);
        if (!e) throw new BadRequestException('Unknown exam for this center');
        if (e.modality !== r.modality) throw new BadRequestException(`"${e.name}" is not a ${r.modality} exam`);
      }
    }
    await this.dataSource.transaction(async (m) => {
      await m.delete(RadiologyExamScheduleEntity, { clinicId });
      if (dto.rows.length) {
        await m.save(RadiologyExamScheduleEntity, dto.rows.map((r) => m.create(RadiologyExamScheduleEntity, { ...r, examId: r.examId || null, clinicId })));
      }
    });
    return this.getSchedule(clinicId);
  }

  // ─── Slots ───────────────────────────────────────────────────────────────

  /**
   * Opening windows of an exam on a weekday. An exam with hours of its own (e.g. "knee MRI on
   * Tuesdays") is only done then; otherwise it follows its machine's (modality) hours.
   * Capacity is still the machine's: exams of one modality share the same machines.
   */
  private async windowsFor(clinicId: string, exam: { id: string; modality: string }, dow: number) {
    const own = await this.scheduleRepo.find({ where: { clinicId, examId: exam.id } });
    if (own.length) return own.filter((w) => w.dayOfWeek === dow);
    return this.scheduleRepo.find({ where: { clinicId, modality: exam.modality as any, dayOfWeek: dow, examId: IsNull() } });
  }

  /**
   * Free start times for an exam on a day. Capacity is per modality: with 2
   * scanners, 2 CT exams can overlap. Every active order of that modality
   * (booked online, at the desk or by referral) uses one place for its
   * exam's duration.
   */
  async getSlots(clinicId: string, examId: string, day: string): Promise<ExamSlot[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    const exam = await this.getExam(clinicId, examId);
    if ((await this.availability.closure({ clinicId }, day)).closed) return [];
    const dow = atLocal(day, '12:00').getDay();
    const windows = await this.windowsFor(clinicId, exam, dow);
    if (!windows.length) return [];

    const dayStart = atLocal(day, '00:00');
    const dayEnd = new Date(dayStart.getTime() + 24 * 3600_000);
    const busy = await this.busyIntervals(clinicId, exam.modality, dayStart, dayEnd);
    const minStart = Date.now() + 15 * 60_000;
    const step = exam.durationMin * 60_000;
    const slots: ExamSlot[] = [];

    for (const w of windows.sort((a, b) => a.openTime.localeCompare(b.openTime))) {
      const close = atLocal(day, w.closeTime).getTime();
      for (let t = atLocal(day, w.openTime).getTime(); t + step <= close; t += step) {
        if (t < minStart) continue;
        const used = busy.filter((b) => b.start < t + step && t < b.end).length;
        const available = w.parallelCapacity - used;
        if (available > 0) {
          slots.push({ start: new Date(t).toISOString(), end: new Date(t + step).toISOString(), available });
        }
      }
    }
    return slots;
  }

  /**
   * Why a day has no free slot, so the desk is told what to fix:
   * CLOSED (closure / suspended), NO_HOURS (no hours for this modality on this weekday),
   * TOO_SHORT (the exam is longer than every window), PAST (day over) or FULL (all booked).
   */
  async slotsEmptyReason(clinicId: string, examId: string, day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    const exam = await this.getExam(clinicId, examId);
    const dow = atLocal(day, '12:00').getDay();
    const base = { modality: exam.modality, dayOfWeek: dow, durationMin: exam.durationMin };
    if ((await this.availability.closure({ clinicId }, day)).closed) return { reason: 'CLOSED', ...base };
    const windows = await this.windowsFor(clinicId, exam, dow);
    if (!windows.length) return { reason: 'NO_HOURS', ...base };
    const step = exam.durationMin * 60_000;
    if (windows.every((w) => atLocal(day, w.openTime).getTime() + step > atLocal(day, w.closeTime).getTime())) {
      return { reason: 'TOO_SHORT', ...base };
    }
    const lastClose = Math.max(...windows.map((w) => atLocal(day, w.closeTime).getTime()));
    if (lastClose - step < Date.now() + 15 * 60_000) return { reason: 'PAST', ...base };
    return { reason: 'FULL', ...base };
  }

  private async busyIntervals(clinicId: string, modality: string, from: Date, to: Date) {
    const rows: Array<{ start: Date; duration: number | null }> = await this.dataSource.query(
      `SELECT o.scheduled_for AS start, e.duration_min AS duration
       FROM ancillary_order o
       JOIN radiology_order_detail d ON d.order_id = o.id
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       WHERE o.type = 'RADIOLOGY'
         AND (o.destination_clinic_id = $1 OR (o.destination_clinic_id IS NULL AND o.clinic_id = $1))
         AND d.modality::text = $2
         AND o.status IN ('SUBMITTED','SCHEDULED','RECEIVED','IN_PROGRESS')
         AND o.scheduled_for >= $3 AND o.scheduled_for < $4`,
      [clinicId, modality, from, to],
    );
    return rows.map((r) => {
      const start = new Date(r.start).getTime();
      return { start, end: start + (r.duration || 15) * 60_000 };
    });
  }

  // ─── Booking ─────────────────────────────────────────────────────────────

  /**
   * Books an exam on a free slot. A Postgres advisory lock per (center,
   * modality) serialises concurrent bookings so the last place cannot be
   * taken twice.
   */
  async book(
    clinicId: string,
    dto: BookExamDto,
    actor: { userId: string; patientId: string; online: boolean },
  ): Promise<AncillaryOrderEntity> {
    const exam = await this.getExam(clinicId, dto.examId);
    if (actor.online && !exam.onlineBookable) throw new ForbiddenException('This exam cannot be booked online');
    const start = new Date(dto.slotStart);
    if (isNaN(start.getTime())) throw new BadRequestException('Invalid slot');
    const center = await this.getCenter(clinicId);
    if (center.inHospital) {
      throw new BadRequestException({
        code: 'HOSPITAL_NO_APPOINTMENTS',
        message: 'Hospitals work with tickets: take a ticket for the service instead',
      });
    }
    await this.availability.assertOpen({ clinicId, branchId: center.branchId }, localDay(start));

    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.query(`SELECT pg_advisory_lock(hashtext($1))`, [`ris-book:${clinicId}:${exam.modality}`]);
      const slots = await this.getSlots(clinicId, exam.id, localDay(start));
      const slot = slots.find((s) => new Date(s.start).getTime() === start.getTime());
      if (!slot) throw new ConflictException('This time is no longer available. Please pick another slot.');

      if (dto.orderId) {
        // A referral sent to this center: give it a time, keep the doctor's order.
        const ref = await this.orderRepo.findOne({ where: { id: dto.orderId } });
        if (
          !ref || ref.type !== ancillary_order_type.RADIOLOGY || ref.patientId !== actor.patientId ||
          (ref.destinationClinicId || ref.clinicId) !== clinicId
        ) throw new NotFoundException('Exam request not found');
        if (ref.status !== ancillary_order_status.SUBMITTED && ref.status !== ancillary_order_status.SCHEDULED) {
          throw new BadRequestException('This exam can no longer be scheduled online');
        }
        if (ref.status === ancillary_order_status.SCHEDULED) {
          await this.orderRepo.update(ref.id, { scheduledFor: start } as any);
        } else {
          await this.orders.updateOrderStatus(ref.id, ancillary_order_status.SCHEDULED, actor.userId, undefined, start.toISOString());
        }
        await this.orderRepo.update(ref.id, { examId: exam.id, onlineBooked: actor.online } as any);
        this.notifyPatientOfBooking(actor.patientId, center.name, exam, start).catch(() => undefined);
        return (await this.orderRepo.findOne({ where: { id: ref.id } }))!;
      }

      const order = await this.orders.createOrder(
        {
          type: ancillary_order_type.RADIOLOGY,
          destinationMode: dto.externalReferringDoctorName ? destination_mode.PAPER_REFERRAL : destination_mode.INTERNAL,
          clinicId,
          destinationClinicId: clinicId,
          branchId: center.branchId ?? undefined,
          patientId: actor.patientId,
          requesterId: actor.userId,
          priority: (dto.priority as order_priority) || order_priority.ROUTINE,
          clinicalIndication: dto.clinicalIndication?.trim() || null,
          externalReferringDoctorName: dto.externalReferringDoctorName?.trim() || null,
          scheduledFor: start,
          examId: exam.id,
          onlineBooked: actor.online,
        } as any,
        { modality: exam.modality, bodyRegion: exam.bodyRegion || exam.name, contrastRequired: exam.contrast },
      );

      this.notifyPatientOfBooking(actor.patientId, center.name, exam, start).catch(() => undefined);
      this.logger.log(`Exam ${exam.name} booked at ${start.toISOString()} (${order.accessionNumber}, center ${clinicId})`);
      return order;
    } finally {
      await runner.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`ris-book:${clinicId}:${exam.modality}`]).catch(() => undefined);
      await runner.release();
    }
  }

  /** The caller's patient record, linked to the center (created if needed). */
  async patientIdForUser(userId: string, clinicId: string, actingPatientId?: string): Promise<string> {
    if (actingPatientId) {
      // Family member (authorised by ActingPatientGuard): link their record to the center.
      const { patient } = await this.patientResolver.resolveOrCreate({ patientId: actingPatientId, clinicId });
      return patient.id;
    }
    const p = await this.patients.linkExistingUserToClinic(userId, clinicId, undefined, undefined, userId);
    return p.id;
  }

  private async notifyPatientOfBooking(patientId: string, centerName: string, exam: RadiologyExamEntity, start: Date) {
    const [p] = await this.dataSource.query(`SELECT user_id FROM patient WHERE id = $1`, [patientId]);
    if (!p?.user_id) return;
    const when = start.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
    this.events.emit('notification.dispatch', {
      type: 'ris.exam.booked',
      category: notification_category.GENERAL_ALERT,
      recipientIds: [p.user_id],
      title: `Examen réservé : ${exam.name}`,
      message: `${centerName}, ${when}.${exam.preparationText ? ` Préparation : ${exam.preparationText}` : ''}`,
      data: { examId: exam.id, link: '/User/MyExams' },
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
    });
  }

  /** The patient's upcoming radiology exams (any center) with their ticket. */
  /** byPatient: `userId` is a patient id (acting for a family member). */
  async myExams(userId: string, byPatient = false) {
    const rows = await this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.scheduled_for AS "scheduledFor",
              o.queue_ticket_id AS "ticketId", o.online_booked AS "onlineBooked",
              c.name AS "centerName", c.id AS "centerId",
              -- Paper referral, no center chosen yet: the patient picks one (order-place popup).
              (o.destination_clinic_id IS NULL AND o.destination_mode::text IN ('PATIENT','EXTERNAL','PAPER_REFERRAL')) AS "needsCenter",
              e.name AS "examName", e.preparation_text AS "preparationText",
              d.modality, d.body_region AS "bodyRegion",
              t."ticketDisplay" AS "ticketDisplay", t.status AS "ticketStatus"
       FROM ancillary_order o
       JOIN patient p ON p.id = o.patient_id
       LEFT JOIN clinic c ON c.id = o.destination_clinic_id
                          OR (o.destination_clinic_id IS NULL AND o.destination_mode::text NOT IN ('PATIENT','EXTERNAL','PAPER_REFERRAL') AND c.id = o.clinic_id)
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       LEFT JOIN radiology_order_detail d ON d.order_id = o.id
       LEFT JOIN queue_ticket t ON t.id = o.queue_ticket_id
       WHERE ${byPatient ? 'p.id' : 'p.user_id'} = $1 AND o.type = 'RADIOLOGY'
         AND o.status IN ('SUBMITTED','SCHEDULED','RECEIVED','IN_PROGRESS')
       ORDER BY o.scheduled_for ASC NULLS LAST
       LIMIT 50`,
      [userId],
    );
    return rows;
  }

  async cancelMyExam(userId: string, orderId: string, actingPatientId?: string) {
    const [row] = await this.dataSource.query(
      `SELECT o.id, o.status FROM ancillary_order o JOIN patient p ON p.id = o.patient_id
       WHERE o.id = $1 AND ${actingPatientId ? 'p.id' : 'p.user_id'} = $2 AND o.type = 'RADIOLOGY'`,
      [orderId, actingPatientId ?? userId],
    );
    if (!row) throw new NotFoundException('Exam not found');
    if (row.status !== ancillary_order_status.SCHEDULED && row.status !== ancillary_order_status.SUBMITTED) {
      throw new BadRequestException('This exam can no longer be cancelled online. Please call the center.');
    }
    await this.orders.updateOrderStatus(orderId, ancillary_order_status.CANCELLED, userId, 'Cancelled by the patient');
    return { ok: true };
  }

  // ─── Check-in → ticket in the center queue ───────────────────────────────

  /**
   * Patient arrives at the desk: the exam is checked in (RECEIVED, which also
   * pushes it to the scanner worklist) and a ticket is issued in the center's
   * queue of the day. The ticket number carries the destination (N-007-SCAN);
   * technicians call the next patient of their exam type. Several exams of
   * the same patient that day share one ticket.
   */
  async checkIn(clinicId: string, orderId: string, userId: string, pay: CheckInPayment = {}) {
    const order = await this.orderRepo.findOne({ where: { id: orderId }, relations: ['patient'] });
    if (!order || order.type !== ancillary_order_type.RADIOLOGY) throw new NotFoundException('Exam not found');
    if ((order.destinationClinicId || order.clinicId) !== clinicId) throw new ForbiddenException('Exam of another center');
    if (order.queueTicketId) {
      const existing = await this.queueRepo.getTicket(order.queueTicketId);
      if (existing && ![queue_ticket_status.CANCELLED, queue_ticket_status.NO_SHOW, queue_ticket_status.COMPLETED].includes(existing.status)) {
        throw new ConflictException(`Already checked in (ticket ${existing.ticketDisplay})`);
      }
    }
    if (![ancillary_order_status.SUBMITTED, ancillary_order_status.SCHEDULED, ancillary_order_status.RECEIVED].includes(order.status)) {
      throw new BadRequestException(`Exam is ${order.status}`);
    }

    const [detail] = await this.dataSource.query(`SELECT modality::text AS modality FROM radiology_order_detail WHERE order_id = $1`, [orderId]);
    const modality: string | null = detail?.modality ?? null;
    const center = await this.getCenter(clinicId);
    if (!center.branchId) throw new BadRequestException('The center has no branch');

    // Billing first: with "pay at check-in" no ticket is issued until the
    // patient part is paid (or a cashier chose "pay later").
    const billing = await this.billingSvc.chargeAtCheckIn(clinicId, orderId, userId, pay);

    if (order.status !== ancillary_order_status.RECEIVED) {
      await this.orders.updateOrderStatus(orderId, ancillary_order_status.RECEIVED, userId);
    }

    const session = await this.queueRepo.findOrCreateDepartmentSession(clinicId, center.branchId, localDay(), userId);
    if (session.status === queue_session_status.CLOSED) {
      throw new BadRequestException('The queue of the center is closed today');
    }

    const p: any = order.patient || {};
    const [sameVisit] = await this.dataSource.query(
      `SELECT id FROM queue_ticket
       WHERE queue_session_id = $1 AND patient_id = $2 AND status IN ('WAITING','CALLED','IN_PROGRESS','ON_HOLD')
       LIMIT 1`,
      [session.id, order.patientId],
    );
    const ticket = sameVisit
      ? await this.queueRepo.getTicket(sameVisit.id)
      : await this.queue.joinQueue(
          {
            queueSessionId: session.id,
            patientId: order.patientId,
            patientName: `${p.lastName ?? ''} ${p.firstName ?? ''}`.trim() || undefined,
            patientPhone: p.phoneNumber || undefined,
            entryType: order.onlineBooked || order.scheduledFor ? queue_entry_type.APPOINTMENT : queue_entry_type.WALK_IN,
            notes: order.accessionNumber,
          } as any,
          p.userId || undefined,
          { displaySuffix: RadiologyBookingService.destinationCode(modality) },
        );

    await this.dataSource.query(
      `UPDATE queue_ticket SET ancillary_order_id = COALESCE(ancillary_order_id, $1) WHERE id = $2`,
      [orderId, ticket.id],
    );
    await this.orderRepo.update(orderId, { queueTicketId: ticket.id, checkedInAt: new Date() } as any);

    this.events.emit('ris.order.checked_in', { clinicId, orderId, ticketId: ticket.id, userId });
    return {
      ticketId: ticket.id,
      ticketDisplay: ticket.ticketDisplay,
      ticketNumber: ticket.ticketNumber,
      position: ticket.positionInQueue,
      estimatedWaitMinutes: ticket.estimatedWaitMinutes,
      destinationModality: modality,
      trackingPath: `/Ticket/${ticket.id}`,
      invoiceId: billing.invoiceId,
    };
  }

  // ─── Center queue ────────────────────────────────────────────────────────

  private async departmentSession(clinicId: string, userId?: string) {
    const center = await this.getCenter(clinicId);
    if (!center.branchId) throw new BadRequestException('The center has no branch');
    return this.queueRepo.findOrCreateDepartmentSession(clinicId, center.branchId, localDay(), userId);
  }

  /**
   * Today's center queue. Each ticket carries the exam types still to do
   * (checked-in exams not finished); the board groups them by exam type.
   */
  async board(clinicId: string, day: string = localDay()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('date must be YYYY-MM-DD');
    const center = await this.getCenter(clinicId);
    const isToday = day === algeriaNow().date;
    const hours = isToday ? await this.hoursToday(clinicId, center.branchId) : null;
    let [session] = await this.dataSource.query(
      `SELECT id, status FROM queue_session WHERE clinic_id = $1 AND date = $2 AND owner_type = 'DEPARTMENT' LIMIT 1`,
      [clinicId, day],
    );
    // The queue opens by itself during the center's hours (Horaires des examens): no need to
    // check a first patient in to "create" it.
    if (!session && hours?.phase === 'in' && center.branchId) {
      const s = await this.departmentSession(clinicId);
      session = { id: s.id, status: s.status };
    }
    const tickets = session
      ? await this.dataSource.query(
          `SELECT t.id, t."ticketDisplay" AS "ticketDisplay", t."ticketNumber" AS "ticketNumber", t.status,
                  t."priorityScore" AS "priorityScore", t."joinedAt" AS "joinedAt", t."calledAt" AS "calledAt",
                  t.patient_id AS "patientId",
                  COALESCE(json_agg(json_build_object(
                    'orderId', o.id, 'accessionNumber', o.accession_number, 'status', o.status,
                    'modality', d.modality::text, 'examName', e.name, 'bodyRegion', d.body_region
                  ) ORDER BY o.checked_in_at) FILTER (WHERE o.id IS NOT NULL), '[]') AS exams
           FROM queue_ticket t
           LEFT JOIN ancillary_order o ON o.queue_ticket_id = t.id AND o.status IN ('RECEIVED','IN_PROGRESS','RESULT_READY','COMPLETED')
           LEFT JOIN radiology_order_detail d ON d.order_id = o.id
           LEFT JOIN radiology_exam e ON e.id = o.exam_id
           WHERE t.queue_session_id = $1
             AND t.status IN ('WAITING','CALLED','IN_PROGRESS','ON_HOLD','COMPLETED','NO_SHOW')
           GROUP BY t.id
           ORDER BY t."priorityScore" ASC, t."joinedAt" ASC`,
          [session.id],
        )
      : [];
    await this.attachPatients(tickets);
    for (const tk of tickets) {
      const pending = (tk.exams || []).filter((x: any) => x.status === 'RECEIVED' || x.status === 'IN_PROGRESS');
      tk.pendingModalities = [...new Set(pending.map((x: any) => x.modality).filter(Boolean))];
      const active = (tk.exams || []).find((x: any) => x.status === 'IN_PROGRESS') || pending[0];
      tk.currentModality = active?.modality ?? null;
    }
    return {
      center: { id: center.id, name: center.name, branchId: center.branchId },
      date: day,
      sessionId: session?.id ?? null,
      sessionStatus: session?.status ?? null,
      /** Why the queue is (not) open: today's hours of the center, closures. */
      hours,
      tickets,
    };
  }

  /**
   * Today's opening of the center from its exam hours (earliest opening, latest closing of
   * the day) and closures — what the queue page explains when the queue is closed.
   */
  async hoursToday(clinicId: string, branchId: string | null) {
    const now = algeriaNow();
    const rows: Array<{ open: string | null; close: string | null; any: number }> = await this.dataSource.query(
      `SELECT MIN(open_time) FILTER (WHERE day_of_week = $2) AS open,
              MAX(close_time) FILTER (WHERE day_of_week = $2) AS close,
              COUNT(*)::int AS any
         FROM radiology_exam_schedule WHERE clinic_id = $1`,
      [clinicId, now.weekday],
    );
    const r = rows[0] ?? { open: null, close: null, any: 0 };
    const closure = await this.availability.closure({ clinicId, branchId: branchId ?? undefined } as any, now.date).catch(() => null);
    const closedToday = !!closure?.closed;
    const phase: 'off' | 'before' | 'in' | 'after' =
      closedToday || !r.open || !r.close ? 'off' : now.hhmm < r.open ? 'before' : now.hhmm >= r.close ? 'after' : 'in';
    return {
      hasSchedule: Number(r.any) > 0,
      open: r.open,
      close: r.close,
      closedToday,
      closureReason: closedToday ? (closure as any)?.reason ?? null : null,
      phase,
    };
  }

  /** Past days of the center queue with their counts (history view). */
  async queueHistory(clinicId: string, days = 30) {
    const n = Math.min(Math.max(Math.floor(Number(days) || 30), 1), 180);
    return this.dataSource.query(
      `SELECT s.id, s.date::text AS date, s.status,
              COUNT(t.id)::int AS total,
              COUNT(t.id) FILTER (WHERE t.status = 'COMPLETED')::int AS completed,
              COUNT(t.id) FILTER (WHERE t.status = 'NO_SHOW')::int AS "noShow",
              ROUND(AVG(EXTRACT(EPOCH FROM (t."calledAt" - t."joinedAt")) / 60) FILTER (WHERE t."calledAt" IS NOT NULL))::int AS "avgWaitMin"
       FROM queue_session s
       LEFT JOIN queue_ticket t ON t.queue_session_id = s.id
       WHERE s.clinic_id = $1 AND s.owner_type = 'DEPARTMENT' AND s.date >= (CURRENT_DATE - $2::int)
       GROUP BY s.id ORDER BY s.date DESC`,
      [clinicId, n],
    );
  }

  /** Calls the next waiting patient who has an exam of this type to do. */
  async callNext(clinicId: string, modality: string, userId: string) {
    const session = await this.departmentSession(clinicId, userId);
    const [next] = await this.dataSource.query(
      `SELECT t.id FROM queue_ticket t
       WHERE t.queue_session_id = $1 AND t.status = 'WAITING' AND t."hasArrived" = true
         AND EXISTS (
           SELECT 1 FROM ancillary_order o JOIN radiology_order_detail d ON d.order_id = o.id
           WHERE o.queue_ticket_id = t.id AND o.status = 'RECEIVED' AND d.modality::text = $2
         )
       ORDER BY t."priorityScore" ASC, t."joinedAt" ASC
       LIMIT 1`,
      [session.id, modality],
    );
    if (!next) return null;
    return this.queue.callNext(session.id, userId, next.id);
  }

  async setQueueState(clinicId: string, action: 'open' | 'pause' | 'resume' | 'close') {
    const session = await this.departmentSession(clinicId);
    if (action === 'open') {
      // Open now, also outside the hours or after it was closed (reception decides).
      if (session.status === queue_session_status.OPEN) return session;
      return this.queueRepo.updateSession(session.id, { status: queue_session_status.OPEN, closedAt: null } as any);
    }
    if (action === 'pause') return this.queue.pauseQueue(session.id);
    if (action === 'resume') return this.queue.resumeQueue(session.id);
    return this.queue.closeQueue(session.id);
  }

  /**
   * Ticket actions keep the exams in step:
   *  - start: the exam of `modality` goes IN_PROGRESS
   *  - complete: if the patient still has another checked-in exam, the ticket
   *    goes back to the queue for it; otherwise the ticket is completed.
   */
  async ticketAction(
    clinicId: string,
    ticketId: string,
    action: 'start' | 'complete' | 'no-show',
    userId: string,
    modality?: string,
  ) {
    const ticket = await this.assertTicketOfCenter(clinicId, ticketId);
    const exams: Array<{ id: string; status: string; modality: string }> = await this.dataSource.query(
      `SELECT o.id, o.status, d.modality::text AS modality
       FROM ancillary_order o JOIN radiology_order_detail d ON d.order_id = o.id
       WHERE o.queue_ticket_id = $1 AND o.status IN ('RECEIVED','IN_PROGRESS')
       ORDER BY o.checked_in_at ASC NULLS LAST`,
      [ticketId],
    );

    if (action === 'start') {
      const updated = await this.queue.startService(ticketId);
      const target = exams.find((e) => e.status === 'RECEIVED' && (!modality || e.modality === modality));
      if (target) await this.orders.updateOrderStatus(target.id, ancillary_order_status.IN_PROGRESS, userId);
      return updated;
    }

    if (action === 'complete') {
      const remaining = exams.filter((e) => e.status === 'RECEIVED');
      if (remaining.length) {
        // Next exam of the same visit: back in the queue, same number.
        await this.dataSource.query(
          `UPDATE queue_ticket SET status = 'WAITING', "calledAt" = NULL, "serviceStartAt" = NULL WHERE id = $1`,
          [ticketId],
        );
        await this.queueRepo.recalculatePositions(ticket.queueSessionId);
        return this.queueRepo.getTicket(ticketId);
      }
      return this.queue.completeService(ticketId);
    }

    return this.queue.markNoShow(ticketId);
  }

  private async assertTicketOfCenter(clinicId: string, ticketId: string) {
    const ticket = await this.queueRepo.getTicket(ticketId);
    if (!ticket) throw new NotFoundException('Ticket not found');
    const session: any = ticket.queueSession;
    if (!session || session.ownerType !== 'DEPARTMENT' || session.clinicId !== clinicId) {
      throw new ForbiddenException('Ticket of another queue');
    }
    return ticket;
  }

  /** Facility of an order (for access checks). */
  async facilityOfOrder(orderId: string): Promise<string | null> {
    const o = await this.orderRepo.findOne({ where: { id: orderId }, select: ['id', 'clinicId', 'destinationClinicId'] });
    return o ? o.destinationClinicId || o.clinicId : null;
  }

  /** Orders of a day for the desk (bookings + walk-ins), with ticket info. */
  async dayList(clinicId: string, day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    const from = atLocal(day, '00:00');
    const to = new Date(from.getTime() + 24 * 3600_000);
    return this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.scheduled_for AS "scheduledFor",
              o.online_booked AS "onlineBooked", o.checked_in_at AS "checkedInAt", o.priority,
              o.queue_ticket_id AS "ticketId", t."ticketDisplay" AS "ticketDisplay", t.status AS "ticketStatus",
              e.name AS "examName", e.price, d.modality::text AS modality, d.body_region AS "bodyRegion",
              o.patient_id AS "patientId"
       FROM ancillary_order o
       LEFT JOIN radiology_exam e ON e.id = o.exam_id
       LEFT JOIN radiology_order_detail d ON d.order_id = o.id
       LEFT JOIN queue_ticket t ON t.id = o.queue_ticket_id
       WHERE o.type = 'RADIOLOGY'
         AND (o.destination_clinic_id = $1 OR (o.destination_clinic_id IS NULL AND o.clinic_id = $1))
         AND o.status NOT IN ('CANCELLED','REJECTED')
         AND (
           (o.scheduled_for >= $2 AND o.scheduled_for < $3)
           OR (o.checked_in_at >= $2 AND o.checked_in_at < $3)
           OR (o.scheduled_for IS NULL AND o.status IN ('SUBMITTED','RECEIVED','IN_PROGRESS') AND o.created_at < $3)
         )
       ORDER BY COALESCE(o.scheduled_for, o.created_at) ASC`,
      [clinicId, from, to],
    ).then((rows: any[]) => this.attachPatients(rows));
  }

  private attachPatients<T extends { patientId?: string | null }>(rows: T[]): Promise<T[]> {
    return attachPatientNames(this.patientRepo, rows);
  }
}
