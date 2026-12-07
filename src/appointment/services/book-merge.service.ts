import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  patientsWithoutDoctor,
  settleQueuesForModeSwitch,
  staleLayoutCondition,
  UNSERVED_TICKET,
} from 'src/clinic_queue/queue-mode-switch';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, In } from 'typeorm';
import { AppointmentEntity } from '../entity/appointment.entity';
import {
  appointment_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { queryRows } from 'src/common/utils/query-rows';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { CalenderService } from '../calender.service';
import { pickSlot } from '../utils/pick-slot';

export type BookMode = 'PER_DOCTOR' | 'SHARED';

const UPCOMING = ['PENDING', 'CONFIRMED', 'BOOKED', 'RESCHEDULED'];
/** Why a switch marked a booking "needs a new time" (rescheduledReason). */
const NO_DOCTOR = 'No doctor chosen for the new agenda';
const NO_TIME = 'Time not free in the new agenda';

export interface MergeBooking {
  appointmentId: string;
  date: string;
  startTime: string;
  patientName: string | null;
  doctorId: string | null;
  doctorName: string | null;
  /** shared → per doctor: a doctor who works then and is free (null = none found) */
  suggestedDoctorId: string | null;
  /** Where it lands: same time, another time that day, or the "to reschedule" list. */
  outcome?: 'SAME' | 'MOVED' | 'RESCHEDULE';
  /** "HH:MM" in the new agenda (SAME / MOVED). */
  newTime?: string | null;
}

/**
 * A branch has ONE appointment book: shared (days without a doctor) or per
 * doctor. Switching mode used to leave the upcoming bookings of the old book
 * where they were — invisible in the new mode, and their times bookable twice.
 * This moves them into the book in use, same day and time:
 *   per doctor → shared  the booking keeps its doctor;
 *   shared → per doctor  staff pick the doctor for each (suggested: one who
 *                        works then and is free);
 * a booking whose time is not free there (or without a doctor) goes to the
 * "needs a new time" list and the patient is told. Past bookings stay as they
 * were (history).
 */
@Injectable()
export class BookMergeService {
  private readonly logger = new Logger(BookMergeService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly days: AppointmentDayRepository,
    private readonly calendar: CalenderService,
    private readonly events: EventEmitter2,
  ) {}

  private async branch(branchId: string) {
    const [b] = await this.dataSource.query(
      `SELECT id, clinic_id, scheduling_mode AS mode FROM clinic_branch WHERE id = $1`,
      [branchId],
    );
    if (!b) throw new NotFoundException('Branch not found');
    return b as { id: string; clinic_id: string; mode: BookMode };
  }

  /** Upcoming bookings that are NOT in the book of `target`. */
  private async strays(
    branchId: string,
    target: BookMode,
  ): Promise<MergeBooking[]> {
    const otherBook =
      target === 'SHARED' ? 'd.doctor_id IS NOT NULL' : 'd.doctor_id IS NULL';
    const rows: any[] = await this.dataSource.query(
      `SELECT a.id, to_char(d.date, 'YYYY-MM-DD') AS date, to_char(s."startTime", 'HH24:MI') AS start,
              COALESCE(a.doctor_id, d.doctor_id) AS doctor_id,
              NULLIF(trim(coalesce(du."firstName", '') || ' ' || coalesce(du."lastName", '')), '') AS doctor_name,
              NULLIF(trim(coalesce(pu."firstName", '') || ' ' || coalesce(pu."lastName", '')), '') AS patient_name
         FROM appointment a
         JOIN appointment_slot s ON s.id = a.slot_id
         JOIN appointment_day d ON d.id = s.appointment_day_id
         LEFT JOIN doctor dr ON dr.id = COALESCE(a.doctor_id, d.doctor_id)
         LEFT JOIN "user" du ON du.id = dr.user_id
         LEFT JOIN "user" pu ON pu.id = a.user_id
        WHERE d.branch_id = $1 AND ${otherBook} AND d.date >= CURRENT_DATE
          AND a.status = ANY($2::appointment_status_enum[])
        ORDER BY d.date, s."startTime"`,
      [branchId, UPCOMING],
    );
    // walk-in guests: the name is an encrypted column, read through the entity
    const guests = rows.filter((r) => !r.patient_name).map((r) => r.id);
    const guestNames = new Map<string, string | null>();
    if (guests.length) {
      const list = await this.dataSource.manager.find(AppointmentEntity, {
        where: { id: In(guests) },
        select: ['id', 'guestName'],
      });
      list.forEach((a) => guestNames.set(a.id, (a as any).guestName ?? null));
    }
    return rows.map((r) => ({
      appointmentId: r.id,
      date: r.date,
      startTime: r.start,
      patientName: r.patient_name ?? guestNames.get(r.id) ?? null,
      doctorId: r.doctor_id ?? null,
      doctorName: r.doctor_name ?? null,
      suggestedDoctorId: null,
    }));
  }

  /** Active doctors of the branch. */
  private async doctors(
    branchId: string,
  ): Promise<{ id: string; name: string }[]> {
    return this.dataSource.query(
      `SELECT d.id, NULLIF(trim(coalesce(u."firstName", '') || ' ' || coalesce(u."lastName", '')), '') AS name
         FROM doctor_branch_associations a JOIN doctor d ON d.id = a.doctor_id JOIN "user" u ON u.id = d.user_id
        WHERE a.branch_id = $1 AND a."isActive" = true
        ORDER BY name`,
      [branchId],
    );
  }

  /**
   * A doctor who works at that weekday / time here (weekly availability) and has
   * no other booking then. Reads only: nothing is created for a preview.
   */
  private async suggestDoctor(
    branchId: string,
    date: string,
    start: string,
    doctorIds: string[],
    taken: Set<string>,
  ) {
    if (!doctorIds.length) return null;
    // works then: his weekly availability here covers that time, or he has none of
    // his own (follows the facility hours); free: no booking of his at that time
    const rows: { doctor_id: string }[] = await this.dataSource.query(
      `SELECT doc.id AS doctor_id
         FROM unnest($2::uuid[]) AS doc(id)
        WHERE (
                NOT EXISTS (SELECT 1 FROM doctor_availability x WHERE x.branch_id = $1 AND x.doctor_id = doc.id)
                OR EXISTS (
                  SELECT 1 FROM doctor_availability av
                   WHERE av.branch_id = $1 AND av.doctor_id = doc.id AND av."isAvailable" = true
                     AND av."dayOfWeek" = EXTRACT(DOW FROM $3::date)
                     AND $4::time >= av."startTime" AND $4::time < av."endTime"
                     AND NOT ($4::time >= COALESCE(av."breakStartTime", '23:59') AND $4::time < COALESCE(av."breakEndTime", '00:00')))
              )
          AND NOT EXISTS (
            SELECT 1 FROM appointment a2
              JOIN appointment_slot s2 ON s2.id = a2.slot_id
              JOIN appointment_day d2 ON d2.id = s2.appointment_day_id
             WHERE COALESCE(a2.doctor_id, d2.doctor_id) = doc.id AND d2.date = $3::date
               AND to_char(s2."startTime", 'HH24:MI') = $6::text AND a2.status = ANY($5::appointment_status_enum[]))
        ORDER BY doc.id`,
      [branchId, doctorIds, date, start, UPCOMING, start],
    );
    const free = rows
      .map((r) => r.doctor_id)
      .find((id) => !taken.has(`${id}|${date}|${start}`));
    if (free) taken.add(`${free}|${date}|${start}`);
    return free ?? null;
  }

  /**
   * Bookings an earlier switch marked "needs a new time" whose own slot is in
   * the book of `target` (still held for them): switching back gives them
   * their time again. Only upcoming days; nobody else may have taken the slot.
   */
  private async restorable(branchId: string, target: BookMode): Promise<MergeBooking[]> {
    const book = target === 'SHARED' ? 'd.doctor_id IS NULL' : 'd.doctor_id = a.doctor_id';
    const rows: any[] = await this.dataSource.query(
      `SELECT a.id, to_char(d.date, 'YYYY-MM-DD') AS date, to_char(s."startTime", 'HH24:MI') AS start, a.doctor_id,
              NULLIF(trim(coalesce(du."firstName", '') || ' ' || coalesce(du."lastName", '')), '') AS doctor_name
         FROM appointment a
         JOIN appointment_slot s ON s.id = a.slot_id
         JOIN appointment_day d ON d.id = s.appointment_day_id
         LEFT JOIN doctor dr ON dr.id = a.doctor_id
         LEFT JOIN "user" du ON du.id = dr.user_id
        WHERE d.branch_id = $1 AND ${book} AND d.date >= CURRENT_DATE
          AND a.status = 'NEEDS_RESCHEDULING' AND a."rescheduledReason" = ANY($2)
          AND NOT EXISTS (SELECT 1 FROM appointment o WHERE o.slot_id = s.id AND o.id <> a.id
                            AND o.status = ANY($3::appointment_status_enum[]))
        ORDER BY d.date, s."startTime"`,
      [branchId, [NO_DOCTOR, NO_TIME], UPCOMING],
    );
    return rows.map((r) => ({
      appointmentId: r.id,
      date: r.date,
      startTime: r.start,
      patientName: null,
      doctorId: r.doctor_id ?? null,
      doctorName: r.doctor_name ?? null,
      suggestedDoctorId: null,
    }));
  }

  /** Patients waiting in an open queue of the layout the switch leaves (they move to the new queues). */
  private async waitingToMove(branchId: string, target: BookMode, current: BookMode): Promise<number> {
    if (target === current) return 0;
    const [row] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM queue_ticket t JOIN queue_session s ON s.id = t.queue_session_id
        WHERE s.branch_id = $1 AND s.service_id IS NULL AND s.status::text IN ('OPEN', 'PAUSED')
          AND ${staleLayoutCondition(target)} AND t.status::text = ANY($2)`,
      [branchId, UNSERVED_TICKET],
    );
    return row?.n ?? 0;
  }

  /** What would move into the book of `target` (default: the branch's current book). */
  async preview(branchId: string, target?: BookMode) {
    const b = await this.branch(branchId);
    const mode = target ?? b.mode ?? 'PER_DOCTOR';
    const bookings = await this.strays(branchId, mode);
    const doctors = await this.doctors(branchId);
    if (mode === 'PER_DOCTOR') {
      const taken = new Set<string>();
      for (const x of bookings) {
        x.suggestedDoctorId =
          x.doctorId ??
          (await this.suggestDoctor(
            branchId,
            x.date,
            x.startTime,
            doctors.map((d) => d.id),
            taken,
          ));
      }
    }
    // Where each booking lands, with the same rule as the move itself
    const plans = new Map<string, any[]>();
    const given = new Map<string, Set<string>>();
    for (const x of bookings) {
      const doctorId =
        mode === 'SHARED' ? null : (x.doctorId ?? x.suggestedDoctorId);
      if (mode === 'PER_DOCTOR' && !doctorId) {
        x.outcome = 'RESCHEDULE';
        x.newTime = null;
        continue;
      }
      const key = `${doctorId ?? 'shared'}|${x.date}`;
      if (!plans.has(key))
        plans.set(
          key,
          await this.days.plannedSlots(b.clinic_id, branchId, doctorId, x.date),
        );
      if (!given.has(key)) given.set(key, new Set());
      const hit = pickSlot(plans.get(key)!, x.startTime, given.get(key));
      if (hit) given.get(key)!.add(hit.startTime);
      x.outcome = !hit ? 'RESCHEDULE' : hit.same ? 'SAME' : 'MOVED';
      x.newTime = hit?.startTime ?? null;
    }
    // Only waiting patients no doctor took stop a switch to per doctor; every
    // other open queue is closed or carried over by the switch itself.
    const blocked =
      mode === 'PER_DOCTOR' && mode !== (b.mode ?? 'PER_DOCTOR')
        ? await patientsWithoutDoctor(this.dataSource, branchId)
        : 0;
    return {
      branchId,
      currentMode: b.mode ?? 'PER_DOCTOR',
      mode,
      openQueue: blocked > 0,
      queuePatientsWithoutDoctor: blocked,
      queueWaitingToMove: await this.waitingToMove(branchId, mode, b.mode ?? 'PER_DOCTOR'),
      restored:
        mode !== (b.mode ?? 'PER_DOCTOR') ? (await this.restorable(branchId, mode)).length : 0,
      bookings,
      doctors,
    };
  }

  /**
   * Switches the branch to `mode` (when different) and moves the stray upcoming
   * bookings into its book. `doctors`: shared → per doctor, the doctor chosen
   * for each booking (missing / null = "needs a new time").
   */
  async apply(
    branchId: string,
    mode: BookMode,
    doctors: Record<string, string | null | undefined> = {},
  ) {
    const b = await this.branch(branchId);
    const switching = (b.mode ?? 'PER_DOCTOR') !== mode;
    if (switching) {
      // empty queues of the old layout close now; waiting patients are carried
      // into the new layout after the switch (branch.mode.changed)
      await settleQueuesForModeSwitch(this.dataSource, branchId, mode);
      // the new book must exist before bookings can move into it (a shared day needs SHARED mode)
      await this.dataSource.query(
        `UPDATE clinic_branch
            SET scheduling_mode = $2::text::branch_scheduling_mode,
                "branchQueueSettings" = jsonb_set(COALESCE("branchQueueSettings"::jsonb, '{}'::jsonb), '{useSharedQueue}', to_jsonb($2::text = 'SHARED'))::json
          WHERE id = $1`,
        [branchId, mode],
      );
    }

    const strays = await this.strays(branchId, mode);
    let moved = 0;
    let toReschedule = 0;
    for (const x of strays) {
      const doctorId =
        mode === 'SHARED'
          ? x.doctorId
          : (x.doctorId ?? doctors[x.appointmentId] ?? null);
      const ok =
        mode === 'PER_DOCTOR' && !doctorId
          ? false
          : await this.moveOne(b.clinic_id, branchId, x, mode, doctorId);
      if (ok) moved++;
      else {
        await this.needsNewTime(
          x,
          mode === 'PER_DOCTOR' && !doctorId
            ? NO_DOCTOR
            : NO_TIME,
        );
        toReschedule++;
      }
    }

    // back in the book they were taken from: they keep their time
    let restored = 0;
    if (switching) {
      for (const x of await this.restorable(branchId, mode)) {
        await this.dataSource.query(
          `UPDATE appointment SET status = 'CONFIRMED', "rescheduledReason" = NULL, "statusChangedAt" = now() WHERE id = $1`,
          [x.appointmentId],
        );
        await this.notifyNewTime(x, x.startTime, 'The appointment keeps its time');
        restored++;
      }
    }

    if (switching) {
      // the old book's future days are empty now: the usual cleanup removes them
      this.events.emit('branch.mode.changed', {
        branchId,
        clinicId: b.clinic_id,
        mode,
      });
    }
    this.logger.log(
      `Branch ${branchId} book ${mode}: ${moved} moved, ${restored} restored, ${toReschedule} to reschedule`,
    );
    return { mode, switched: switching, moved, restored, toReschedule };
  }

  /** Same day and time in the target book; false when that time is not free there. */
  private async moveOne(
    clinicId: string,
    branchId: string,
    x: MergeBooking,
    mode: BookMode,
    doctorId: string | null,
  ) {
    const day = await this.days.ensureDayWithSlots(
      mode === 'SHARED' ? (null as any) : doctorId!,
      clinicId,
      x.date,
      branchId,
    );
    if (!day) return false;
    let newTime: string | null = null;
    try {
      const ok = await this.dataSource.transaction(async (m) => {
        const [appt] = await m.query(
          `SELECT id, slot_id, user_id, status FROM appointment WHERE id = $1 FOR UPDATE`,
          [x.appointmentId],
        );
        if (!appt || !UPCOMING.includes(appt.status)) return false;
        const [old] = await m.query(
          `SELECT id, user_id, patient_id, status::text AS status FROM appointment_slot WHERE id = $1`,
          [appt.slot_id],
        );
        // same time if free there, else the nearest free slot that day (one rule with the preview)
        const freeSlots: { id: string; startTime: string; endTime: string }[] =
          await m.query(
            `SELECT id, "startTime", "endTime" FROM appointment_slot
            WHERE appointment_day_id = $1 AND "isBooked" = false AND "isBlocked" = false
            ORDER BY "startTime", "slotNumber" FOR UPDATE SKIP LOCKED`,
            [day.id],
          );
        const hit = pickSlot(
          freeSlots.map((f) => ({ ...f, free: true })),
          x.startTime,
        );
        const chosen = hit
          ? freeSlots.find(
              (f) => String(f.startTime).slice(0, 5) === hit.startTime,
            )
          : null;
        if (!chosen) return false;
        const target = queryRows(
          await m.query(
            `UPDATE appointment_slot SET "isBooked" = true, user_id = $2, patient_id = $4, status = $3::text::appointment_slot_status_enum
              WHERE id = $1 AND "isBooked" = false RETURNING id`,
            [
              chosen.id,
              old?.user_id ?? null,
              !old?.status || old.status === 'AVAILABLE'
                ? 'BOOKED'
                : old.status,
              old?.patient_id ?? null,
            ],
          ),
        );
        newTime = hit!.startTime;
        if (!target.length) return false;
        await m.query(
          // the doctor of the agenda it lands in (shared slot: the chosen / kept doctor)
          `UPDATE appointment
              SET slot_id = $2,
                  doctor_id = COALESCE((SELECT doctor_id FROM appointment_slot WHERE id = $2), $3::uuid, doctor_id),
                  "updatedAt" = now()
            WHERE id = $1`,
          [x.appointmentId, target[0].id, doctorId],
        );
        if (old) {
          await m.query(
            `UPDATE appointment_slot SET "isBooked" = false, user_id = NULL, patient_id = NULL, status = 'AVAILABLE' WHERE id = $1`,
            [old.id],
          );
        }
        return true;
      });
      // Same day, another time: the patient is told the new time
      if (ok && newTime && newTime !== x.startTime.slice(0, 5))
        this.notifyNewTime(x, newTime);
      return ok;
    } finally {
      await this.calendar
        .invalidateDayCache(
          clinicId,
          branchId,
          doctorId as any,
          new Date(x.date),
        )
        .catch(() => undefined);
      if (x.doctorId)
        await this.calendar
          .invalidateDayCache(clinicId, branchId, x.doctorId, new Date(x.date))
          .catch(() => undefined);
      await this.calendar
        .invalidateDayCache(clinicId, branchId, null as any, new Date(x.date))
        .catch(() => undefined);
    }
  }

  private async notifyNewTime(
    x: MergeBooking,
    time: string,
    reason = 'The facility moved to one agenda',
  ) {
    const [a] = await this.dataSource.query(
      `SELECT id, user_id, doctor_id, clinic_id FROM appointment WHERE id = $1`,
      [x.appointmentId],
    );
    if (!a) return;
    this.events.emit('appointment.rescheduled', {
      eventName: 'appointment.rescheduled',
      appointmentId: a.id,
      patientId: a.user_id,
      doctorId: a.doctor_id,
      clinicId: a.clinic_id,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: {
        doctorName: x.doctorName ?? '',
        date: x.date,
        time,
        rescheduledBy: 'SYSTEM',
        reason,
      },
      data: { appointmentId: a.id },
    });
  }

  private async needsNewTime(x: MergeBooking, reason: string) {
    const [a] = await this.dataSource.query(
      `SELECT id, user_id, doctor_id, clinic_id FROM appointment WHERE id = $1`,
      [x.appointmentId],
    );
    if (!a) return;
    await this.dataSource.query(
      `UPDATE appointment SET status = 'NEEDS_RESCHEDULING', "rescheduledReason" = $2, "statusChangedAt" = now() WHERE id = $1`,
      [x.appointmentId, reason],
    );
    this.events.emit('appointment.needs_rescheduling', {
      eventName: 'appointment.needs_rescheduling',
      appointmentId: a.id,
      patientId: a.user_id,
      doctorId: a.doctor_id,
      clinicId: a.clinic_id,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: { doctorName: x.doctorName ?? '', date: x.date, reason },
      data: { appointmentId: a.id },
    });
  }
}

export function parseBookMode(v: unknown): BookMode {
  if (v === 'SHARED' || v === 'PER_DOCTOR') return v;
  throw new HttpException(
    { code: 'BOOK_MODE_INVALID', message: 'mode must be SHARED or PER_DOCTOR' },
    HttpStatus.BAD_REQUEST,
  );
}
