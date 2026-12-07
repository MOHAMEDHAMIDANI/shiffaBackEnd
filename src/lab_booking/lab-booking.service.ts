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
import { DataSource, Repository } from 'typeorm';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';
import { AvailabilityService } from 'src/working_hours/availability.service';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { OrdersService } from 'src/orders/orders.service';
import { ClinicQueueService } from 'src/clinic_queue/clinic_queue.service';
import { QueueRepository } from 'src/clinic_queue/clinic_queue.repository';
import { LabOrderService } from 'src/lab/lab-order.service';
import { RadiologyBookingService, localDay } from 'src/radiology_booking/radiology-booking.service';
import { attachPatientNames } from 'src/radiology_booking/patient-names';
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
import { LabHoursEntity } from './lab-hours.entity';
import { BookTestsDto, ReplaceLabHoursDto } from './lab-booking.dto';

export interface LabSlot {
  start: string;
  end: string;
  available: number;
}

/** "Day" key on the patient's ticket: where to go (sampling room). */
const LAB_SUFFIX = 'LAB';

function atLocal(day: string, hhmm: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi, 0, 0);
}

/**
 * Lab booking, like a radiology center: the patient books TESTS from the lab's catalog and
 * a time (sampling hours set by the lab), the desk checks the patient in (the tests are
 * received: items + tubes, as for a walk-in) and a ticket is issued in the lab's own queue
 * (department queue, opens by itself during the sampling hours). Doctor books and doctor
 * queues are not involved.
 */
@Injectable()
export class LabBookingService {
  private readonly logger = new Logger(LabBookingService.name);

  constructor(
    @InjectRepository(LabHoursEntity) private readonly hoursRepo: Repository<LabHoursEntity>,
    @InjectRepository(AncillaryOrderEntity) private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(PatientEntity) private readonly patientRepo: Repository<PatientEntity>,
    private readonly orders: OrdersService,
    private readonly labOrders: LabOrderService,
    private readonly radiology: RadiologyBookingService,
    private readonly queue: ClinicQueueService,
    private readonly queueRepo: QueueRepository,
    private readonly availability: AvailabilityService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
  ) {}

  // ─── Lab ─────────────────────────────────────────────────────────────────

  async getLab(clinicId: string) {
    const lab = await this.radiology.getCenter(clinicId);
    if (lab.facilityType !== 'LABORATORY') throw new BadRequestException('Not a laboratory');
    return lab;
  }

  /** Tests and panels the lab offers (price, fasting, turnaround). */
  catalog(clinicId: string) {
    return this.dataSource.query(
      `SELECT ci.id, COALESCE(p.code, t.code) AS code, COALESCE(p.section, t.section) AS section,
              COALESCE(p.name_fr, t.name_fr) AS "nameFr", COALESCE(p.name_en, t.name_en) AS "nameEn",
              COALESCE(p.name_ar, t.name_ar) AS "nameAr", ci.price::float AS price,
              COALESCE(ci.tat_hours, t.tat_hours) AS "tatHours", COALESCE(t.fasting, false) AS fasting,
              (p.id IS NOT NULL) AS panel
         FROM lab_catalog_item ci
         LEFT JOIN lab_panel p ON p.id = ci.panel_id
         LEFT JOIN lab_test t ON t.id = ci.test_id
        WHERE ci.clinic_id = $1 AND ci.active
        ORDER BY 2, 4`,
      [clinicId],
    );
  }

  /** Public info for the landing page "Book a test" modal. */
  async publicInfo(clinicId: string) {
    const lab = await this.getLab(clinicId);
    const [items, hours] = await Promise.all([this.catalog(clinicId), this.getHours(clinicId)]);
    const byDay = new Map<number, { open: string; close: string }>();
    for (const r of hours) {
      const cur = byDay.get(r.dayOfWeek);
      byDay.set(r.dayOfWeek, {
        open: !cur || r.openTime < cur.open ? r.openTime : cur.open,
        close: !cur || r.closeTime > cur.close ? r.closeTime : cur.close,
      });
    }
    return {
      id: lab.id,
      name: lab.name,
      // a hospital's lab takes tickets, not appointments
      onlineBooking: !lab.inHospital && items.length > 0 && hours.length > 0,
      hours: [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([dayOfWeek, h]) => ({ dayOfWeek, ...h })),
      items,
    };
  }

  /** The caller's patient record (or the family member's), linked to the lab. */
  patientIdForUser(userId: string, clinicId: string, actingPatientId?: string) {
    return this.radiology.patientIdForUser(userId, clinicId, actingPatientId);
  }

  // ─── Sampling hours ──────────────────────────────────────────────────────

  getHours(clinicId: string) {
    return this.hoursRepo.find({ where: { clinicId }, order: { dayOfWeek: 'ASC', openTime: 'ASC' } });
  }

  async replaceHours(clinicId: string, dto: ReplaceLabHoursDto) {
    for (const r of dto.rows) {
      if (r.openTime >= r.closeTime) {
        throw new BadRequestException({ code: 'HOURS_CLOSE_BEFORE_OPEN', message: 'Closing time must be after opening time' });
      }
    }
    await this.dataSource.transaction(async (m) => {
      await m.delete(LabHoursEntity, { clinicId });
      if (dto.rows.length) {
        await m.save(
          LabHoursEntity,
          dto.rows.map((r) =>
            m.create(LabHoursEntity, {
              clinicId,
              dayOfWeek: r.dayOfWeek,
              openTime: r.openTime,
              closeTime: r.closeTime,
              slotMinutes: r.slotMinutes ?? 15,
              parallelCapacity: r.parallelCapacity ?? 2,
            }),
          ),
        );
      }
    });
    return this.getHours(clinicId);
  }

  // ─── Slots ───────────────────────────────────────────────────────────────

  /** Free times of a day: every booked (active) lab request at that time uses one place. */
  async getSlots(clinicId: string, day: string): Promise<LabSlot[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    if ((await this.availability.closure({ clinicId }, day)).closed) return [];
    const dow = atLocal(day, '12:00').getDay();
    const windows = (await this.hoursRepo.find({ where: { clinicId, dayOfWeek: dow } })).sort((a, b) =>
      a.openTime.localeCompare(b.openTime),
    );
    if (!windows.length) return [];
    const from = atLocal(day, '00:00');
    const to = new Date(from.getTime() + 24 * 3600_000);
    const booked: Array<{ start: Date }> = await this.dataSource.query(
      `SELECT o.scheduled_for AS start FROM ancillary_order o
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1
          AND o.status IN ('SUBMITTED','SCHEDULED','RECEIVED','IN_PROGRESS')
          AND o.scheduled_for >= $2 AND o.scheduled_for < $3`,
      [clinicId, from, to],
    );
    const times = booked.map((b) => new Date(b.start).getTime());
    const minStart = Date.now() + 15 * 60_000;
    const slots: LabSlot[] = [];
    for (const w of windows) {
      const step = Math.max(5, w.slotMinutes) * 60_000;
      const close = atLocal(day, w.closeTime).getTime();
      for (let t = atLocal(day, w.openTime).getTime(); t + step <= close; t += step) {
        if (t < minStart) continue;
        const used = times.filter((x) => x >= t && x < t + step).length;
        const available = w.parallelCapacity - used;
        if (available > 0) slots.push({ start: new Date(t).toISOString(), end: new Date(t + step).toISOString(), available });
      }
    }
    return slots;
  }

  /** Why a day has no free time: CLOSED, NO_HOURS, PAST or FULL. */
  async slotsEmptyReason(clinicId: string, day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    const dow = atLocal(day, '12:00').getDay();
    if ((await this.availability.closure({ clinicId }, day)).closed) return { reason: 'CLOSED', dayOfWeek: dow };
    const windows = await this.hoursRepo.find({ where: { clinicId, dayOfWeek: dow } });
    if (!windows.length) return { reason: 'NO_HOURS', dayOfWeek: dow };
    const lastClose = Math.max(...windows.map((w) => atLocal(day, w.closeTime).getTime()));
    if (lastClose < Date.now() + 15 * 60_000) return { reason: 'PAST', dayOfWeek: dow };
    return { reason: 'FULL', dayOfWeek: dow };
  }

  // ─── Booking ─────────────────────────────────────────────────────────────

  /** Books tests on a free time (advisory lock per lab: the last place is not taken twice). */
  async book(clinicId: string, dto: BookTestsDto, actor: { userId: string; patientId: string; online: boolean }) {
    const lab = await this.getLab(clinicId);
    if (lab.inHospital) {
      throw new BadRequestException({ code: 'HOSPITAL_NO_APPOINTMENTS', message: 'Hospitals work with tickets' });
    }
    const start = new Date(dto.slotStart);
    if (isNaN(start.getTime())) throw new BadRequestException('Invalid slot');
    const ids = [...new Set(dto.catalogItemIds)];
    const items: Array<{ id: string; code: string; nameFr: string; price: number; fasting: boolean }> = (
      await this.catalog(clinicId)
    ).filter((i: any) => ids.includes(i.id));
    if (items.length !== ids.length) {
      throw new BadRequestException({ code: 'LAB_TEST_UNKNOWN', message: 'A chosen test is not offered by this lab' });
    }
    await this.availability.assertOpen({ clinicId, branchId: lab.branchId }, localDay(start));

    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    const lock = `lab-book:${clinicId}`;
    try {
      await runner.query(`SELECT pg_advisory_lock(hashtext($1))`, [lock]);
      const slots = await this.getSlots(clinicId, localDay(start));
      if (!slots.some((s) => new Date(s.start).getTime() === start.getTime())) {
        throw new ConflictException({ code: 'SLOT_TAKEN', message: 'This time is no longer available. Please pick another one.' });
      }
      const order = await this.orders.createOrder(
        {
          type: ancillary_order_type.LAB,
          destinationMode: destination_mode.INTERNAL,
          clinicId,
          branchId: lab.branchId ?? undefined,
          destinationClinicId: clinicId,
          destinationBranchId: lab.branchId ?? undefined,
          patientId: actor.patientId,
          requesterId: actor.userId,
          priority: order_priority.ROUTINE,
          externalReferringDoctorName: dto.prescriberName?.trim() || null,
          scheduledFor: start,
          onlineBooked: actor.online,
        } as any,
        {
          // The chosen tests (catalog ids are kept: check-in receives exactly these).
          requestedTests: items.map((i) => ({ testName: i.nameFr, code: i.code, testCode: i.code, catalogItemId: i.id })),
        },
      );
      this.notifyBooked(actor.patientId, lab.name, items, start).catch(() => undefined);
      this.logger.log(`Lab tests booked at ${start.toISOString()} (${order.accessionNumber}, lab ${clinicId})`);
      return order;
    } finally {
      await runner.query(`SELECT pg_advisory_unlock(hashtext($1))`, [lock]).catch(() => undefined);
      await runner.release();
    }
  }

  private async notifyBooked(patientId: string, labName: string, items: Array<{ nameFr: string; fasting: boolean }>, start: Date) {
    const [p] = await this.dataSource.query(`SELECT user_id FROM patient WHERE id = $1`, [patientId]);
    if (!p?.user_id) return;
    const when = start.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
    const fasting = items.some((i) => i.fasting);
    this.events.emit('notification.dispatch', {
      type: 'lab.tests.booked',
      category: notification_category.GENERAL_ALERT,
      recipientIds: [p.user_id],
      title: `Analyses réservées : ${labName}`,
      message: `${when} — ${items.map((i) => i.nameFr).join(', ')}.${fasting ? ' À jeun.' : ''}`,
      data: { link: '/User/LabResults' },
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
    });
  }

  /** The patient's lab bookings and requests still open (any lab), with their ticket. */
  async myBookings(userOrPatientId: string, byPatient = false) {
    return this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.scheduled_for AS "scheduledFor",
              o.queue_ticket_id AS "ticketId", o.online_booked AS "onlineBooked",
              c.name AS "labName", c.id AS "labId", d."requestedTests" AS tests,
              t."ticketDisplay" AS "ticketDisplay", t.status AS "ticketStatus", t."positionInQueue" AS position
         FROM ancillary_order o
         JOIN patient p ON p.id = o.patient_id
         LEFT JOIN clinic c ON c.id = o.destination_clinic_id
         LEFT JOIN lab_order_detail d ON d.order_id = o.id
         LEFT JOIN queue_ticket t ON t.id = o.queue_ticket_id
        WHERE ${byPatient ? 'p.id' : 'p.user_id'} = $1 AND o.type = 'LAB'
          AND o.status IN ('SUBMITTED','SCHEDULED','RECEIVED','IN_PROGRESS')
        ORDER BY o.scheduled_for ASC NULLS LAST
        LIMIT 50`,
      [userOrPatientId],
    );
  }

  async cancelMine(userId: string, orderId: string, actingPatientId?: string) {
    const [row] = await this.dataSource.query(
      `SELECT o.id, o.status FROM ancillary_order o JOIN patient p ON p.id = o.patient_id
        WHERE o.id = $1 AND ${actingPatientId ? 'p.id' : 'p.user_id'} = $2 AND o.type = 'LAB'`,
      [orderId, actingPatientId ?? userId],
    );
    if (!row) throw new NotFoundException('Booking not found');
    if (row.status !== ancillary_order_status.SCHEDULED && row.status !== ancillary_order_status.SUBMITTED) {
      throw new BadRequestException({ code: 'LAB_CANNOT_CANCEL', message: 'Already received by the lab: please call the lab.' });
    }
    await this.orders.updateOrderStatus(orderId, ancillary_order_status.CANCELLED, userId, 'Cancelled by the patient');
    return { ok: true };
  }

  // ─── Desk ────────────────────────────────────────────────────────────────

  /** Bookings and requests of a day for the desk, with their ticket. */
  async dayList(clinicId: string, day: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new BadRequestException('date must be YYYY-MM-DD');
    const from = atLocal(day, '00:00');
    const to = new Date(from.getTime() + 24 * 3600_000);
    const rows = await this.dataSource.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.scheduled_for AS "scheduledFor",
              o.online_booked AS "onlineBooked", o.checked_in_at AS "checkedInAt",
              o.queue_ticket_id AS "ticketId", t."ticketDisplay" AS "ticketDisplay", t.status AS "ticketStatus",
              d."requestedTests" AS tests, o.patient_id AS "patientId"
         FROM ancillary_order o
         LEFT JOIN lab_order_detail d ON d.order_id = o.id
         LEFT JOIN queue_ticket t ON t.id = o.queue_ticket_id
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1
          AND o.status NOT IN ('CANCELLED','REJECTED')
          AND ((o.scheduled_for >= $2 AND o.scheduled_for < $3) OR (o.checked_in_at >= $2 AND o.checked_in_at < $3)
               -- walk-ins / e-orders received that day, still without a ticket
               OR (o.created_at >= $2 AND o.created_at < $3 AND o.queue_ticket_id IS NULL
                   AND o.status IN ('SUBMITTED','SCHEDULED','RECEIVED')))
        ORDER BY COALESCE(o.scheduled_for, o.checked_in_at, o.created_at) ASC`,
      [clinicId, from, to],
    );
    return attachPatientNames(this.patientRepo, rows);
  }

  /**
   * The patient arrives: the booked tests are received (items + tubes, like a walk-in) and a
   * ticket is issued in the lab queue of the day (N-007-LAB). Already checked in → conflict.
   */
  async checkIn(clinicId: string, orderId: string, userId: string) {
    const order = await this.orderRepo.findOne({ where: { id: orderId }, relations: ['patient'] });
    if (!order || order.type !== ancillary_order_type.LAB || order.destinationClinicId !== clinicId) {
      throw new NotFoundException('Lab request not found');
    }
    if (order.queueTicketId) {
      const existing = await this.queueRepo.getTicket(order.queueTicketId);
      if (existing && ![queue_ticket_status.CANCELLED, queue_ticket_status.NO_SHOW, queue_ticket_status.COMPLETED].includes(existing.status)) {
        throw new ConflictException({ code: 'ALREADY_CHECKED_IN', message: `Already checked in (ticket ${existing.ticketDisplay})` });
      }
    }
    if (![ancillary_order_status.SUBMITTED, ancillary_order_status.SCHEDULED, ancillary_order_status.RECEIVED].includes(order.status)) {
      throw new BadRequestException(`Request is ${order.status}`);
    }
    const lab = await this.getLab(clinicId);
    if (!lab.branchId) throw new BadRequestException('The lab has no branch');

    const session = await this.queueRepo.findOrCreateDepartmentSession(clinicId, lab.branchId, localDay(), userId);
    if (session.status === queue_session_status.CLOSED) {
      throw new BadRequestException({ code: 'QUEUE_CLOSED', message: 'The lab queue is closed today' });
    }

    // Receive the booked tests (catalog ids kept at booking). A doctor's e-order without
    // catalog ids is received at the lab inbox as before; it still gets its ticket here.
    const [detail] = await this.dataSource.query(`SELECT "requestedTests" AS tests FROM lab_order_detail WHERE order_id = $1`, [orderId]);
    const catalogIds = ((detail?.tests as any[]) || []).map((t) => t?.catalogItemId).filter(Boolean);
    if (catalogIds.length) {
      await this.labOrders.receive({ clinicId, branchId: order.destinationBranchId ?? lab.branchId }, orderId, userId, catalogIds);
    } else if (order.status !== ancillary_order_status.RECEIVED) {
      await this.orders.updateOrderStatus(orderId, ancillary_order_status.RECEIVED, userId);
    }

    const p: any = order.patient || {};
    const [sameVisit] = await this.dataSource.query(
      `SELECT id FROM queue_ticket
        WHERE queue_session_id = $1 AND patient_id = $2 AND status IN ('WAITING','CALLED','IN_PROGRESS','ON_HOLD') LIMIT 1`,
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
            entryType: order.scheduledFor ? queue_entry_type.APPOINTMENT : queue_entry_type.WALK_IN,
            notes: order.accessionNumber,
          } as any,
          p.userId || undefined,
          { displaySuffix: LAB_SUFFIX },
        );
    if (!ticket) throw new BadRequestException('Ticket not created');
    await this.dataSource.query(`UPDATE queue_ticket SET ancillary_order_id = COALESCE(ancillary_order_id, $1) WHERE id = $2`, [
      orderId,
      ticket.id,
    ]);
    await this.orderRepo.update(orderId, { queueTicketId: ticket.id, checkedInAt: new Date() } as any);
    return {
      ticketId: ticket.id,
      ticketDisplay: ticket.ticketDisplay,
      position: ticket.positionInQueue,
      estimatedWaitMinutes: ticket.estimatedWaitMinutes,
      trackingPath: `/Ticket/${ticket.id}`,
    };
  }

  // ─── Lab queue ───────────────────────────────────────────────────────────

  private async session(clinicId: string, userId?: string) {
    const lab = await this.getLab(clinicId);
    if (!lab.branchId) throw new BadRequestException('The lab has no branch');
    return this.queueRepo.findOrCreateDepartmentSession(clinicId, lab.branchId, localDay(), userId);
  }

  /** Today's sampling hours and closures: why the queue is (not) open. */
  async hoursToday(clinicId: string, branchId: string | null) {
    const now = algeriaNow();
    const [r] = await this.dataSource.query(
      `SELECT MIN(open_time) FILTER (WHERE day_of_week = $2) AS open,
              MAX(close_time) FILTER (WHERE day_of_week = $2) AS close,
              COUNT(*)::int AS any
         FROM lab_hours WHERE clinic_id = $1`,
      [clinicId, now.weekday],
    );
    const closure = await this.availability.closure({ clinicId, branchId: branchId ?? undefined } as any, now.date).catch(() => null);
    const closedToday = !!closure?.closed;
    const open: string | null = r?.open ?? null;
    const close: string | null = r?.close ?? null;
    const phase: 'off' | 'before' | 'in' | 'after' =
      closedToday || !open || !close ? 'off' : now.hhmm < open ? 'before' : now.hhmm >= close ? 'after' : 'in';
    return {
      hasSchedule: Number(r?.any ?? 0) > 0,
      open,
      close,
      closedToday,
      closureReason: closedToday ? (closure as any)?.reason ?? null : null,
      phase,
    };
  }

  /** Today's lab queue (opens by itself during the sampling hours). */
  async board(clinicId: string, day: string = localDay()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException('date must be YYYY-MM-DD');
    const lab = await this.getLab(clinicId);
    const hours = day === algeriaNow().date ? await this.hoursToday(clinicId, lab.branchId) : null;
    let [session] = await this.dataSource.query(
      `SELECT id, status FROM queue_session WHERE clinic_id = $1 AND date = $2 AND owner_type = 'DEPARTMENT' LIMIT 1`,
      [clinicId, day],
    );
    if (!session && hours?.phase === 'in' && lab.branchId) {
      const s = await this.session(clinicId);
      session = { id: s.id, status: s.status };
    }
    const tickets = session
      ? await this.dataSource.query(
          `SELECT t.id, t."ticketDisplay" AS "ticketDisplay", t."ticketNumber" AS "ticketNumber", t.status,
                  t."priorityScore" AS "priorityScore", t."joinedAt" AS "joinedAt", t."calledAt" AS "calledAt",
                  t."hasArrived" AS "hasArrived", t.patient_id AS "patientId",
                  COALESCE(json_agg(json_build_object(
                    'orderId', o.id, 'accessionNumber', o.accession_number, 'status', o.status, 'tests', d."requestedTests"
                  ) ORDER BY o.checked_in_at) FILTER (WHERE o.id IS NOT NULL), '[]') AS orders
             FROM queue_ticket t
             LEFT JOIN ancillary_order o ON o.queue_ticket_id = t.id
             LEFT JOIN lab_order_detail d ON d.order_id = o.id
            WHERE t.queue_session_id = $1
              AND t.status IN ('WAITING','CALLED','IN_PROGRESS','ON_HOLD','COMPLETED','NO_SHOW')
            GROUP BY t.id
            ORDER BY t."priorityScore" ASC, t."joinedAt" ASC`,
          [session.id],
        )
      : [];
    await attachPatientNames(this.patientRepo, tickets);
    return {
      lab: { id: lab.id, name: lab.name, branchId: lab.branchId },
      date: day,
      sessionId: session?.id ?? null,
      sessionStatus: session?.status ?? null,
      hours,
      tickets,
    };
  }

  /** Past days of the lab queue with their counts (history view). */
  queueHistory(clinicId: string, days = 30) {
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

  async callNext(clinicId: string, userId: string) {
    const s = await this.session(clinicId, userId);
    const [next] = await this.dataSource.query(
      `SELECT id FROM queue_ticket WHERE queue_session_id = $1 AND status = 'WAITING' AND "hasArrived" = true
        ORDER BY "priorityScore" ASC, "joinedAt" ASC LIMIT 1`,
      [s.id],
    );
    if (!next) return null;
    return this.queue.callNext(s.id, userId, next.id);
  }

  async setQueueState(clinicId: string, action: 'open' | 'pause' | 'resume' | 'close') {
    const s = await this.session(clinicId);
    if (action === 'open') {
      if (s.status === queue_session_status.OPEN) return s;
      return this.queueRepo.updateSession(s.id, { status: queue_session_status.OPEN, closedAt: null } as any);
    }
    if (action === 'pause') return this.queue.pauseQueue(s.id);
    if (action === 'resume') return this.queue.resumeQueue(s.id);
    return this.queue.closeQueue(s.id);
  }

  async ticketAction(clinicId: string, ticketId: string, action: 'start' | 'complete' | 'no-show', userId: string) {
    const ticket = await this.queueRepo.getTicket(ticketId);
    const session: any = ticket?.queueSession;
    if (!ticket || !session || session.ownerType !== 'DEPARTMENT' || session.clinicId !== clinicId) {
      throw new ForbiddenException('Ticket of another queue');
    }
    if (action === 'start') return this.queue.startService(ticketId, userId);
    if (action === 'complete') return this.queue.completeService(ticketId);
    return this.queue.markNoShow(ticketId);
  }
}
