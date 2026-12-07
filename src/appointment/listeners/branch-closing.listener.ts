import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { appointment_status, NotificationChannel } from 'src/common/enum/all.enum';
import { AppointmentEntity } from '../entity/appointment.entity';
import { queryRows } from 'src/common/utils/query-rows';
import { AppointmentService } from '../appointment.service';
import {
  BRANCH_CLOSING_EVENT,
  BRANCH_REOPENING_EVENT,
  BranchClosingPayload,
  BranchClosingResult,
} from 'src/clinic/facility-archive.service';

/** Marks slots blocked by a branch closing (only those are unblocked on reopening). */
const CLOSED_SLOT_REASON = 'BRANCH_CLOSED';
const UPCOMING = [
  appointment_status.PENDING,
  appointment_status.CONFIRMED,
  appointment_status.BOOKED,
  appointment_status.RESCHEDULED,
];

/**
 * The appointment side of closing / reopening a branch (FacilityArchiveService
 * waits for it through emitAsync):
 *  - upcoming appointments: cancelled (slot freed, patient told) or moved to
 *    the "needs a new time" list (staff of the other branches rebook them);
 *  - future free slots blocked, recurring series paused;
 *  - reopening: only those slots and series come back.
 */
@Injectable()
export class BranchClosingListener {
  private readonly logger = new Logger(BranchClosingListener.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly appointments: AppointmentService,
    private readonly events: EventEmitter2,
  ) {}

  @OnEvent(BRANCH_CLOSING_EVENT)
  async onClosing(p: BranchClosingPayload): Promise<BranchClosingResult> {
    const rows: { id: string; day: string; doctor_name: string | null }[] = await this.dataSource.query(
      `SELECT a.id, to_char(d.date, 'YYYY-MM-DD') AS day,
              NULLIF(trim(coalesce(u."firstName", '') || ' ' || coalesce(u."lastName", '')), '') AS doctor_name
         FROM appointment a
         JOIN appointment_slot s ON s.id = a.slot_id
         JOIN appointment_day d ON d.id = s.appointment_day_id
         LEFT JOIN doctor dr ON dr.id = a.doctor_id
         LEFT JOIN "user" u ON u.id = dr.user_id
        WHERE s.branch_id = $1 AND d.date >= CURRENT_DATE AND a.status = ANY($2::appointment_status_enum[])`,
      [p.branchId, UPCOMING],
    );

    let cancelled = 0;
    let moved = 0;
    for (const r of rows) {
      const appt = await this.dataSource.manager.findOne(AppointmentEntity, { where: { id: r.id } });
      if (!appt) continue;
      try {
        if (p.appointments === 'MOVE') {
          // kept, without its time: listed for rebooking in the facility's other branches
          await this.dataSource.manager.update(AppointmentEntity, { id: appt.id }, {
            status: appointment_status.NEEDS_RESCHEDULING,
            rescheduledReason: p.reason,
            statusChangedAt: new Date(),
          } as any);
          this.events.emit('appointment.needs_rescheduling', {
            eventName: 'appointment.needs_rescheduling',
            appointmentId: appt.id,
            patientId: appt.userId,
            doctorId: appt.doctorId,
            clinicId: appt.clinicId,
            channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
            context: { doctorName: r.doctor_name ?? '', date: r.day, reason: p.reason },
            data: { appointmentId: appt.id },
          });
          moved++;
        } else {
          await this.appointments.cancelAndNotify(appt, p.reason, 'SYSTEM');
          cancelled++;
        }
      } catch (e: any) {
        this.logger.error(`Branch ${p.branchId} closing: appointment ${r.id} failed: ${e.message}`);
      }
    }

    // nothing bookable is left at the branch
    const blocked = queryRows(await this.dataSource.query(
      `UPDATE appointment_slot s SET "isBlocked" = true, "blockedReason" = $2
         FROM appointment_day d
        WHERE d.id = s.appointment_day_id AND s.branch_id = $1 AND d.date >= CURRENT_DATE
          AND s."isBlocked" = false AND s."isBooked" = false
       RETURNING s.id`,
      [p.branchId, CLOSED_SLOT_REASON],
    ));
    const series = queryRows<{ id: string }>(await this.dataSource.query(
      `UPDATE recurring_appointment SET "isActive" = false WHERE clinic_branch_id = $1 AND "isActive" = true RETURNING id`,
      [p.branchId],
    ));

    return { cancelled, moved, blockedSlots: blocked.length, pausedSeries: series.map((s) => s.id) };
  }

  @OnEvent(BRANCH_REOPENING_EVENT)
  async onReopening(p: { branchId: string; pausedSeries: string[] }) {
    await this.dataSource.query(
      `UPDATE appointment_slot SET "isBlocked" = false, "blockedReason" = NULL
        WHERE branch_id = $1 AND "blockedReason" = $2`,
      [p.branchId, CLOSED_SLOT_REASON],
    );
    if (p.pausedSeries?.length) {
      await this.dataSource.query(`UPDATE recurring_appointment SET "isActive" = true WHERE id = ANY($1::uuid[])`, [p.pausedSeries]);
    }
    return true;
  }
}
