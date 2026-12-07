import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { ScheduleResetService } from '../services/schedule-reset.service';
import { queryRows } from 'src/common/utils/query-rows';

/**
 * The clinic changed its opening hours / days / slot length.
 *
 * Doctors who follow the clinic hours (no personal weekly schedule at this
 * branch) are rescheduled automatically: future slots are rebuilt from the new
 * hours and booked patients are moved back onto the same (or closest) time.
 * Patients whose time no longer exists are marked NEEDS_RESCHEDULING and show
 * up in the "needs a new time" list.
 *
 * Doctors with their own schedule are not affected by clinic hours.
 */
@Injectable()
export class BranchScheduleListener {
  private readonly logger = new Logger(BranchScheduleListener.name);
  /** doctor:branch -> last failed attempt (ms); a failing rebuild is retried at most once an hour. */
  private readonly failedAt = new Map<string, number>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly scheduleReset: ScheduleResetService,
  ) {}

  /**
   * The branch switched between "each doctor his own book" and "one book for
   * the facility". Future days of the mode no longer used that have no booking
   * are removed, so no stale slots stay bookable (e.g. a doctor's own slots
   * from his public page while the branch runs a shared book). Days with
   * bookings are kept: those appointments stay valid.
   */
  @OnEvent('branch.mode.changed', { async: true })
  async onBranchModeChanged(payload: {
    branchId: string;
    clinicId: string;
    mode: 'PER_DOCTOR' | 'SHARED';
  }) {
    const { branchId, mode } = payload;
    const sameMode =
      mode === 'SHARED' ? 'd.doctor_id IS NOT NULL' : 'd.doctor_id IS NULL';
    try {
      const removed = await this.dataSource.transaction(async (m) => {
        const days: { id: string }[] = await m.query(
          `SELECT d.id FROM appointment_day d
           WHERE d.branch_id = $1 AND ${sameMode} AND d.date >= CURRENT_DATE
             AND NOT EXISTS (SELECT 1 FROM appointment_slot s WHERE s.appointment_day_id = d.id AND s."isBooked" = true)`,
          [branchId],
        );
        const ids = days.map((d) => d.id);
        if (ids.length) {
          await m.query(
            `DELETE FROM appointment_slot WHERE appointment_day_id = ANY($1)`,
            [ids],
          );
          await m.query(`DELETE FROM appointment_day WHERE id = ANY($1)`, [
            ids,
          ]);
        }
        return ids.length;
      });
      this.logger.log(
        `Branch ${branchId} now ${mode}: ${removed} unused future day(s) of the previous mode removed`,
      );
    } catch (e: any) {
      this.logger.warn(
        `Mode switch cleanup failed for ${branchId}: ${e?.message}`,
      );
    }
  }

  /**
   * Nobody should have to press "reset schedule": any doctor still flagged
   * (old flags, a rebuild that failed) is rebuilt here, every 5 minutes.
   */
  @OnEvent('cron.schedule.reset-sweep', { async: true })
  async sweepFlagged() {
    const rows: { doctor_id: string; branch_id: string; clinic_id: string }[] =
      await this.dataSource.query(
        `SELECT a.doctor_id, a.branch_id, b.clinic_id
       FROM doctor_branch_associations a
       JOIN clinic_branch b ON b.id = a.branch_id
       WHERE a."scheduleNeedsReset" = true AND a."isActive" = true
       LIMIT 20`,
      );
    for (const r of rows) {
      const key = `${r.doctor_id}:${r.branch_id}`;
      const last = this.failedAt.get(key);
      if (last && Date.now() - last < 60 * 60 * 1000) continue;
      try {
        await this.scheduleReset.execute(r.doctor_id, r.clinic_id, r.branch_id);
        this.failedAt.delete(key);
      } catch (e: any) {
        this.failedAt.set(key, Date.now());
        this.logger.warn(
          `Sweep rebuild failed for doctor ${r.doctor_id} at ${r.branch_id}: ${e?.message}`,
        );
      }
    }
    if (rows.length)
      this.logger.log(
        `Schedule sweep: ${rows.length} flagged agenda(s) processed`,
      );
  }

  /**
   * Past slots nobody booked are useless (a day cannot be used once gone) and
   * are most of the table. Every night: delete past free slots that no
   * appointment points to (cancelled ones included), then past days left
   * empty. Booked slots and their days stay: that is the history.
   */
  @OnEvent('cron.agenda.past-cleanup', { async: true })
  async cleanPastSlots() {
    let slots = 0;
    for (let i = 0; i < 20; i++) {
      const rows = queryRows<{ id: string }>(
        await this.dataSource.query(
          `DELETE FROM appointment_slot WHERE id IN (
           SELECT s.id FROM appointment_slot s
             JOIN appointment_day d ON d.id = s.appointment_day_id
            WHERE d.date < CURRENT_DATE
              AND s."isBooked" = false
              AND NOT EXISTS (SELECT 1 FROM appointment a WHERE a.slot_id = s.id)
            LIMIT 5000)
         RETURNING id`,
        ),
      );
      slots += rows.length;
      if (rows.length < 5000) break;
    }
    const days = queryRows<{ id: string }>(
      await this.dataSource.query(
        `DELETE FROM appointment_day d
        WHERE d.date < CURRENT_DATE
          AND NOT EXISTS (SELECT 1 FROM appointment_slot s WHERE s.appointment_day_id = d.id)
       RETURNING d.id`,
      ),
    );
    this.logger.log(
      `Past agenda cleanup: ${slots} free slot(s), ${days.length} empty day(s) removed`,
    );
  }

  @OnEvent('branch.schedule.changed', { async: true })
  async onBranchScheduleChanged(payload: {
    branchId: string;
    clinicId: string;
  }) {
    const { branchId, clinicId } = payload;
    const [branchRow] = await this.dataSource.query(
      `SELECT "schedulingMode" AS mode FROM clinic_branch WHERE id = $1`,
      [branchId],
    );
    const shared = branchRow?.mode === 'SHARED';
    // Per-doctor books: only doctors who follow the clinic hours are rebuilt.
    // Shared book: no doctor book is touched, only the branch days below.
    const doctors: { doctor_id: string; own: boolean }[] = shared
      ? []
      : await this.dataSource.query(
          `SELECT a.doctor_id,
              EXISTS (SELECT 1 FROM doctor_availability da
                      WHERE da.doctor_id = a.doctor_id AND da.branch_id = a.branch_id) AS own
       FROM doctor_branch_associations a
       WHERE a.branch_id = $1 AND a."isActive" = true`,
          [branchId],
        );
    for (const d of doctors) {
      if (d.own) continue;
      try {
        await this.scheduleReset.execute(d.doctor_id, clinicId, branchId);
      } catch (e: any) {
        this.logger.warn(
          `Auto reschedule failed for doctor ${d.doctor_id} at ${branchId}: ${e?.message}`,
        );
        // Leave the manual "reschedule" action available for this doctor.
        await this.dataSource.query(
          `UPDATE doctor_branch_associations SET "scheduleNeedsReset" = true WHERE doctor_id = $1 AND branch_id = $2`,
          [d.doctor_id, branchId],
        );
      }
    }
    // Shared (facility) book: drop future branch days that have no booking yet;
    // they are rebuilt from the new hours the next time someone looks.
    let freed: { id: string }[] = [];
    try {
      freed = await this.dataSource.transaction(async (m) => {
        const days: { id: string }[] = await m.query(
          `SELECT d.id FROM appointment_day d
           WHERE d.branch_id = $1 AND d.doctor_id IS NULL AND d.date >= CURRENT_DATE
             AND NOT EXISTS (SELECT 1 FROM appointment_slot s WHERE s.appointment_day_id = d.id AND s."isBooked" = true)`,
          [branchId],
        );
        const ids = days.map((d) => d.id);
        if (ids.length) {
          await m.query(
            `DELETE FROM appointment_slot WHERE appointment_day_id = ANY($1)`,
            [ids],
          );
          await m.query(`DELETE FROM appointment_day WHERE id = ANY($1)`, [
            ids,
          ]);
        }
        return days;
      });
    } catch (e: any) {
      this.logger.warn(
        `Shared book refresh failed for ${branchId}: ${e?.message}`,
      );
    }
    this.logger.log(
      `Branch ${branchId} hours changed: ${doctors.filter((d) => !d.own).length} doctor schedule(s) rebuilt, ${freed.length} shared day(s) refreshed`,
    );
  }
}
