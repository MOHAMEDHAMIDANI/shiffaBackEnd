import { Injectable } from '@nestjs/common';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';
import {
  QueuePhase,
  QueueWindow,
  WorkingHoursService,
  phaseOf,
  resolveQueueWindows,
} from 'src/working_hours/working-hours.service';

export { QueuePhase, QueueWindow, phaseOf };

/**
 * When a queue is open — from the same working-hours rule as appointments
 * (WorkingHoursService): the doctor's working days and hours at the branch,
 * else the branch opening days and hours; a break pauses the queue; the gear
 * settings on the queue page adjust a doctor's queue inside a working day.
 */
@Injectable()
export class QueueHoursService {
  constructor(private readonly workingHours: WorkingHoursService) {}

  /** Opening windows of a queue on a weekday (0 = Sunday). Empty = closed that day. */
  async windowsFor(branch: ClinicBranchEntity, doctorId: string | null, weekday: number): Promise<QueueWindow[]> {
    return resolveQueueWindows(await this.workingHours.context(branch, doctorId, branch.clinicId), weekday);
  }

  /**
   * The day a new ticket belongs to: today while the queue still opens (or is
   * open, or on a break) today; otherwise the next day it opens — patients can
   * take a ticket at night for the next opening.
   */
  async ticketDay(
    branch: ClinicBranchEntity,
    doctorId: string | null,
    now: Date = new Date(),
    todayUnavailable = false,
  ): Promise<{ date: string; phase: QueuePhase; windows: QueueWindow[] }> {
    const ctx = await this.workingHours.context(branch, doctorId, branch.clinicId);
    const t = algeriaNow(now);
    const today = resolveQueueWindows(ctx, t.weekday);
    const phase = phaseOf(today, t.hhmm);
    if (!todayUnavailable && (phase === 'before' || phase === 'in' || phase === 'gap')) {
      return { date: t.date, phase, windows: today };
    }
    for (let i = 1; i <= 14; i++) {
      const day = algeriaNow(new Date(now.getTime() + i * 86_400_000));
      const windows = resolveQueueWindows(ctx, day.weekday);
      if (windows.length) return { date: day.date, phase: 'before', windows };
    }
    // never opens in the next two weeks: keep it on the next day
    return { date: algeriaNow(new Date(now.getTime() + 86_400_000)).date, phase: 'before', windows: [] };
  }
}
