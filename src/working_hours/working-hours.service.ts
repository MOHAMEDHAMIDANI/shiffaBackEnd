import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { DoctorQueueScheduleEntity } from 'src/clinic_queue/entity/doctor_queue_schedule.entity';
import { isBranchOpenOn } from 'src/clinic_branch/scheduling-mode';

/** Resolved working day of a doctor (or of the whole facility). Times "HH:MM:SS". */
export interface WorkingDay {
  open: boolean;
  start: string;
  end: string;
  breaks: Array<{ start: string; end: string }> | null;
  /** e.g. "30 minutes" */
  slotDuration: string;
  maxPatientsPerSlot: number;
  /** where the hours come from */
  source: 'doctor' | 'branch';
}

/** Everything needed to resolve any day of one doctor (or facility) at one branch. */
export interface WorkingContext {
  branch: ClinicBranchEntity | null;
  doctorId: string | null;
  /** the doctor's working days at that branch (empty = follows the branch) */
  rows: DoctorAvailabilityEntity[];
  /** the doctor's queue gear settings at that branch, if any */
  queueSchedule: DoctorQueueScheduleEntity | null;
}

/** A period the queue is open, "HH:MM" (start inclusive, end exclusive). */
export interface QueueWindow {
  start: string;
  end: string;
}

export type QueuePhase = 'off' | 'before' | 'in' | 'gap' | 'after';

// ── time helpers (same normalisation as the appointment code) ────────────────
export function normalizeTime(value: unknown, fallback = '08:00:00'): string {
  if (value == null) return fallback;
  if (value instanceof Date) {
    return `${String(value.getUTCHours()).padStart(2, '0')}:${String(value.getUTCMinutes()).padStart(2, '0')}:00`;
  }
  const m = String(value).trim().match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}:00` : fallback;
}

export function durationToMinutes(value: unknown): number {
  if (value == null) return 30;
  if (typeof value === 'object') {
    const o = value as { hours?: number; minutes?: number };
    const n = (o.hours ?? 0) * 60 + (o.minutes ?? 0);
    if (n > 0) return n;
  }
  const sd = String(value).trim();
  const tl = sd.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (tl) return Number(tl[1]) * 60 + Number(tl[2]);
  if (/^\d+$/.test(sd)) return parseInt(sd, 10);
  const mins = sd.match(/(\d+)\s*(minute|minutes|mins|min)/i);
  const hours = sd.match(/(\d+)\s*(hour|hours|hr|hrs|heure|heures)/i);
  const total = (hours ? parseInt(hours[1], 10) * 60 : 0) + (mins ? parseInt(mins[1], 10) : 0);
  return total > 0 ? total : 30;
}

const hhmm = (t: string) => t.slice(0, 5);

/** The branch's own slot settings (used when a day follows the branch). */
function branchSlotDefaults(branch: ClinicBranchEntity | null): { slotDuration: string; maxPatientsPerSlot: number } {
  let slotDuration = '30 minutes';
  if (branch?.appointmentDuration) slotDuration = `${durationToMinutes(branch.appointmentDuration)} minutes`;
  else if (branch?.appointmentPreferences?.defaultSlotDuration) {
    slotDuration = `${branch.appointmentPreferences.defaultSlotDuration} minutes`;
  }
  const maxPatientsPerSlot = Number(branch?.appointmentPreferences?.maxPatientsPerSlot) || 1;
  return { slotDuration, maxPatientsPerSlot };
}

/**
 * THE working-hours rule, shared by appointments and queues:
 *  - a doctor with working days at the branch: only those days, with that
 *    day's hours, break, slot length and capacity;
 *  - a doctor without working days, or the whole facility (shared mode):
 *    the branch opening days and opening / closing time.
 */
export function resolveWorkingDay(ctx: WorkingContext, weekday: number): WorkingDay {
  const branch = ctx.branch;
  const defaults = branchSlotDefaults(branch);
  if (ctx.doctorId && ctx.rows.length > 0) {
    const row = ctx.rows.find((r) => r.dayOfWeek === weekday && r.isAvailable);
    if (!row) {
      return { open: false, start: '08:00:00', end: '17:00:00', breaks: null, ...defaults, source: 'doctor' };
    }
    const breaks =
      row.breakStartTime && row.breakEndTime
        ? [{ start: normalizeTime(row.breakStartTime), end: normalizeTime(row.breakEndTime) }]
        : null;
    return {
      open: true,
      start: normalizeTime(row.startTime, normalizeTime(branch?.openingTime, '08:00:00')),
      end: normalizeTime(row.endTime, normalizeTime(branch?.closingTime, '17:00:00')),
      breaks,
      slotDuration: row.slotDuration || defaults.slotDuration,
      maxPatientsPerSlot: row.maxPatientsPerSlot || defaults.maxPatientsPerSlot,
      source: 'doctor',
    };
  }
  return {
    open: branch ? isBranchOpenOn(branch.openDays, weekday) : true,
    start: normalizeTime(branch?.openingTime, '08:00:00'),
    end: normalizeTime(branch?.closingTime, '17:00:00'),
    breaks: null,
    ...defaults,
    source: 'branch',
  };
}

/** Pure: opening windows from the queue gear settings (morning / afternoon). */
export function windowsFromQueueSchedule(
  s: Pick<DoctorQueueScheduleEntity, 'morningOpenTime' | 'morningCloseTime' | 'afternoonOpenTime' | 'afternoonCloseTime'>,
  dayEnd: string,
): QueueWindow[] {
  const t = (v: string | null | undefined) => (v && /^\d{1,2}:\d{2}/.test(v) ? hhmm(normalizeTime(v)) : null);
  const mo = t(s.morningOpenTime);
  const mc = t(s.morningCloseTime);
  const ao = t(s.afternoonOpenTime);
  const ac = t(s.afternoonCloseTime);
  const end = hhmm(dayEnd);
  const out: QueueWindow[] = [];
  if (mo && mc && ao && ac) out.push({ start: mo, end: mc }, { start: ao, end: ac }); // morning + afternoon
  else if (mo && mc) out.push({ start: mo, end: mc }); // morning only
  else if (mo && ac) out.push({ start: mo, end: ac }); // one continuous period
  else if (ao && ac) out.push({ start: ao, end: ac }); // afternoon only
  else if (mo) out.push({ start: mo, end }); // opening time only
  else if (ao) out.push({ start: ao, end });
  return out.filter((w) => w.start < w.end).sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Queue opening windows of a day: the working day (a break splits it in two),
 * adjusted by the doctor's queue gear settings when set. Closed day → [].
 */
export function resolveQueueWindows(ctx: WorkingContext, weekday: number): QueueWindow[] {
  const day = resolveWorkingDay(ctx, weekday);
  if (!day.open) return [];
  if (ctx.doctorId && ctx.queueSchedule) {
    const adjusted = windowsFromQueueSchedule(ctx.queueSchedule, day.end);
    if (adjusted.length) return adjusted;
  }
  const s = hhmm(day.start);
  const e = hhmm(day.end);
  if (s >= e) return [];
  const b = day.breaks?.[0];
  if (b && s < hhmm(b.start) && hhmm(b.start) < hhmm(b.end) && hhmm(b.end) < e) {
    return [
      { start: s, end: hhmm(b.start) },
      { start: hhmm(b.end), end: e },
    ];
  }
  return [{ start: s, end: e }];
}

/** Pure: where `time` ("HH:MM") falls within a day's windows. */
export function phaseOf(windows: QueueWindow[], time: string): QueuePhase {
  if (!windows.length) return 'off';
  if (time < windows[0].start) return 'before';
  for (const w of windows) if (time >= w.start && time < w.end) return 'in';
  if (time >= windows[windows.length - 1].end) return 'after';
  return 'gap';
}

/** Loads working contexts from the database (one query per table). */
@Injectable()
export class WorkingHoursService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Context of a doctor (or of the facility when doctorId is null) at a
   * branch. `clinicId` narrows the doctor's working days like the appointment
   * code did (rows of that clinic); defaults to the branch's clinic.
   */
  async context(branchOrId: ClinicBranchEntity | string | null, doctorId: string | null, clinicId?: string | null): Promise<WorkingContext> {
    const branch =
      typeof branchOrId === 'string'
        ? await this.dataSource.getRepository(ClinicBranchEntity).findOne({ where: { id: branchOrId } })
        : branchOrId;
    if (!doctorId) return { branch, doctorId: null, rows: [], queueSchedule: null };
    const where: any = { doctorId };
    if (clinicId) where.clinicId = clinicId;
    if (branch?.id) where.branchId = branch.id;
    const rows = await this.dataSource
      .getRepository(DoctorAvailabilityEntity)
      .find({ where, order: { dayOfWeek: 'ASC', startTime: 'ASC' } as any });
    const queueSchedule = branch?.id
      ? await this.dataSource.getRepository(DoctorQueueScheduleEntity).findOne({ where: { doctorId, branchId: branch.id } as any })
      : null;
    return { branch, doctorId, rows, queueSchedule };
  }

  async dayFor(branch: ClinicBranchEntity | string | null, doctorId: string | null, weekday: number, clinicId?: string | null) {
    return resolveWorkingDay(await this.context(branch, doctorId, clinicId), weekday);
  }

  async queueWindowsFor(branch: ClinicBranchEntity | string | null, doctorId: string | null, weekday: number) {
    return resolveQueueWindows(await this.context(branch, doctorId), weekday);
  }
}
