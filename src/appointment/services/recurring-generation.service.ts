import { AvailabilityService } from 'src/working_hours/availability.service';
import { Injectable, Logger } from '@nestjs/common';
import { RecurringAppointmentRepository } from '../repositories/recurringAppointment.repository';
import { AppointmentRepository } from '../repositories/appointment.repository';
import { AppointmentSlotRepository } from '../repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { AppointmentEntity } from '../entity/appointment.entity';
import { appointment_status } from 'src/common/enum/all.enum';
import { DataSource } from 'typeorm';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { dateOnly, formatDateOnly, nextOccurrenceAfter, occurrenceDates } from './recurrence';

export interface SeriesConflict {
  date: string;
  /** DAY_OFF: not a working day; CLOSED: facility closed / doctor on leave that day */
  reason: 'DAY_OFF' | 'SLOT_TAKEN' | 'CLOSED';
}

/** Max distance from the preferred time when that exact slot is taken. */
const NEAREST_SLOT_MINUTES = 60;

@Injectable()
export class RecurringGenerationService {
  private readonly logger = new Logger(RecurringGenerationService.name);

  constructor(
    private readonly recurringAppointmentRepository: RecurringAppointmentRepository,
    private readonly appointmentRepository: AppointmentRepository,
    private readonly appointmentSlotRepository: AppointmentSlotRepository,
    private readonly appointmentDayRepository: AppointmentDayRepository,
    private readonly dataSource: DataSource,
    private readonly availability: AvailabilityService,
  ) {}

  private limitsOf(recurring: any) {
    const p = recurring.pattern ?? {};
    return {
      count: p.count ?? null,
      until: p.untilDate ?? recurring.endDate ?? p.endDate ?? null,
    };
  }

  /**
   * Books a whole series right away (up to `horizonDays`): the first
   * occurrence on the slot the user picked, then every date of the rule.
   * Dates where the doctor doesn't work or the time is taken are skipped and
   * reported, never booked on someone else's slot.
   */
  async generateSeries(
    recurringAppointmentId: string,
    firstSlotId?: string,
    horizonDays = 182,
  ): Promise<{ created: AppointmentEntity[]; conflicts: SeriesConflict[] }> {
    const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
    if (!recurring || !recurring.isActive) throw new Error('Recurring appointment not found or inactive');

    const dates = occurrenceDates(recurring.startDate, recurring.pattern ?? {}, {
      ...this.limitsOf(recurring),
      horizonDays,
    });
    const created: AppointmentEntity[] = [];
    const conflicts: SeriesConflict[] = [];

    for (let i = 0; i < dates.length; i++) {
      const date = dates[i];
      let apt: AppointmentEntity | null = null;
      let reason: SeriesConflict['reason'] = 'SLOT_TAKEN';
      if (i === 0 && firstSlotId) {
        const closed = await this.availability.closure(
          { clinicId: recurring.clinicId, branchId: recurring.branchId, doctorId: recurring.doctorId },
          formatDateOnly(date),
        );
        if (!closed.closed) apt = await this.bookOccurrenceOnSlot(recurring, firstSlotId, date);
      }
      if (!apt) {
        const res = await this.createOccurrenceOnDate(recurring, date);
        apt = res.appointment;
        reason = res.reason ?? reason;
      }
      if (apt) created.push(apt);
      else conflicts.push({ date: formatDateOnly(date), reason });
    }

    await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
      lastGeneratedDate: dates.length ? dates[dates.length - 1] : recurring.lastGeneratedDate,
      totalOccurrences: (recurring.totalOccurrences || 0) + created.length,
      skippedOccurrences: (recurring.skippedOccurrences || 0) + conflicts.length,
    });
    this.logger.log(`Series ${recurring.id}: ${created.length} booked, ${conflicts.length} skipped`);
    return { created, conflicts };
  }

  /**
   * Cron top-up: books the next `count` dates after the last generated one,
   * within the series' own count / until limits.
   */
  async generateInitialOccurrences(
    recurringAppointmentId: string,
    count = 2,
    firstSlotId?: string,
  ): Promise<AppointmentEntity[]> {
    if (firstSlotId) return (await this.generateSeries(recurringAppointmentId, firstSlotId)).created;

    const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
    if (!recurring || !recurring.isActive) throw new Error('Recurring appointment not found or inactive');
    const limits = this.limitsOf(recurring);
    const created: AppointmentEntity[] = [];
    let total = recurring.totalOccurrences || 0;
    let skipped = recurring.skippedOccurrences || 0;
    let cursor: Date | null = recurring.lastGeneratedDate ? dateOnly(recurring.lastGeneratedDate) : null;

    for (let i = 0; i < count; i++) {
      if (limits.count && total + skipped >= limits.count) break;
      const next = cursor
        ? nextOccurrenceAfter(recurring.startDate, cursor, recurring.pattern ?? {}, limits)
        : occurrenceDates(recurring.startDate, recurring.pattern ?? {}, { ...limits, maxCount: 1 })[0] ?? null;
      if (!next) break;
      cursor = next;
      const { appointment } = await this.createOccurrenceOnDate(recurring, next);
      if (appointment) {
        created.push(appointment);
        total++;
      } else {
        skipped++;
      }
    }

    if (cursor) {
      await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
        lastGeneratedDate: cursor,
        totalOccurrences: total,
        skippedOccurrences: skipped,
      });
    }
    return created;
  }

  async generateFromPattern(recurringPatternId: string, count: number): Promise<number> {
    const recurringAppointments =
      await this.recurringAppointmentRepository.findRecurringAppointmentsByPattern(recurringPatternId);
    let totalCreated = 0;
    for (const recurring of recurringAppointments) {
      if (!recurring.isActive) continue;
      totalCreated += (await this.generateInitialOccurrences(recurring.id, count)).length;
    }
    return totalCreated;
  }

  async regenerateOccurrences(recurringAppointmentId: string, count = 3): Promise<AppointmentEntity[]> {
    return this.generateInitialOccurrences(recurringAppointmentId, count);
  }

  // ── booking one occurrence ─────────────────────────────────────────

  private occurrenceFields(recurring: any) {
    return {
      userId: recurring.userId ?? null,
      clinicId: recurring.clinicId,
      doctorId: recurring.doctorId ?? null,
      guestName: recurring.guestName ?? null,
      guestPhone: recurring.guestPhone ?? null,
      recurringAppointmentId: recurring.id,
      recurringPatternId: recurring.patternId,
      appointmentType: recurring.appointmentType,
      notes: recurring.notes ?? recurring.reason ?? null,
      bookingSource: recurring.userId ? 'USER' : 'STAFF',
      isRecurring: true,
    };
  }

  /** Atomic: the slot is taken only if still free (no double booking). */
  private async claimSlot(manager: any, slotId: string, userId: string | null): Promise<boolean> {
    const r = await manager
      .createQueryBuilder()
      .update(AppointmentSlotEntity)
      .set({ isBooked: true, userId, status: appointment_status.BOOKED })
      .where('id = :id', { id: slotId })
      .andWhere('isBooked = :isBooked', { isBooked: false })
      .andWhere('isBlocked = :isBlocked', { isBlocked: false })
      .execute();
    return !!r.affected;
  }

  private async bookOccurrenceOnSlot(recurring: any, slotId: string, date: Date): Promise<AppointmentEntity | null> {
    return this.dataSource.transaction(async (manager) => {
      const slot = await manager
        .createQueryBuilder(AppointmentSlotEntity, 'slot')
        .setLock('pessimistic_write')
        .where('slot.id = :id', { id: slotId })
        .getOne();
      if (!slot || (slot.doctorId ?? null) !== (recurring.doctorId ?? null)) return null;
      const day = await this.appointmentDayRepository.findDayById(slot.appointmentDayId);
      if (!day || formatDateOnly(dateOnly(day.date)) !== formatDateOnly(date)) return null;
      if (!(await this.claimSlot(manager, slot.id, recurring.userId ?? null))) return null;
      return manager.save(
        manager.create(AppointmentEntity, {
          ...this.occurrenceFields(recurring),
          slotId: slot.id,
          status: recurring.userId ? appointment_status.PENDING : appointment_status.CONFIRMED,
          occurrenceNumber: 1,
        } as any),
      );
    });
  }

  private toMinutes(t?: string | null): number | null {
    const m = String(t ?? '').match(/(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  private async createOccurrenceOnDate(
    recurring: any,
    occurrenceDate: Date,
  ): Promise<{ appointment: AppointmentEntity | null; reason?: SeriesConflict['reason'] }> {
    const closed = await this.availability.closure(
      { clinicId: recurring.clinicId, branchId: recurring.branchId, doctorId: recurring.doctorId },
      formatDateOnly(occurrenceDate),
    );
    if (closed.closed) return { appointment: null, reason: 'CLOSED' };
    const day = await this.appointmentDayRepository.ensureDayWithSlots(
      recurring.doctorId,
      recurring.clinicId,
      formatDateOnly(occurrenceDate),
      recurring.branchId,
    );
    if (!day) return { appointment: null, reason: 'DAY_OFF' };

    const wanted = this.toMinutes(recurring.preferredStartTime);
    const free = (await this.appointmentSlotRepository.findSlotsByDay(day.id))
      .filter((s) => !s.isBooked && !s.isBlocked)
      .map((s) => ({ s, start: this.toMinutes(s.startTime as any) }))
      .filter((x) => x.start !== null)
      .sort((a, b) => Math.abs(a.start! - (wanted ?? a.start!)) - Math.abs(b.start! - (wanted ?? b.start!)));

    for (const { s, start } of free) {
      if (wanted !== null && Math.abs(start! - wanted) > NEAREST_SLOT_MINUTES) break;
      const apt = await this.dataSource.transaction(async (manager) => {
        if (!(await this.claimSlot(manager, s.id, recurring.userId ?? null))) return null;
        return manager.save(
          manager.create(AppointmentEntity, {
            ...this.occurrenceFields(recurring),
            slotId: s.id,
            status: recurring.userId ? appointment_status.PENDING : appointment_status.CONFIRMED,
          } as any),
        );
      });
      if (apt) return { appointment: apt };
    }
    return { appointment: null, reason: 'SLOT_TAKEN' };
  }
}
