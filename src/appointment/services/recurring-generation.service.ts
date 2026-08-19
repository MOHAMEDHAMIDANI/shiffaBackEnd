import { Injectable, Logger } from '@nestjs/common';
import { RecurringAppointmentRepository } from '../repositories/recurringAppointment.repository';
import { AppointmentRepository } from '../repositories/appointment.repository';
import { AppointmentSlotRepository } from '../repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { AppointmentEntity } from '../entity/appointment.entity';
import { appointment_status } from 'src/common/enum/all.enum';
import { DataSource } from 'typeorm';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';

@Injectable()
export class RecurringGenerationService {
  private readonly logger = new Logger(RecurringGenerationService.name);

  constructor(
    private readonly recurringAppointmentRepository: RecurringAppointmentRepository,
    private readonly appointmentRepository: AppointmentRepository,
    private readonly appointmentSlotRepository: AppointmentSlotRepository,
    private readonly appointmentDayRepository: AppointmentDayRepository,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Generate the first N occurrences immediately (used after booking recurring series).
   */
  async generateInitialOccurrences(
    recurringAppointmentId: string,
    count = 2,
    firstSlotId?: string,
  ): Promise<AppointmentEntity[]> {
    const recurring =
      await this.recurringAppointmentRepository.findRecurringAppointmentById(
        recurringAppointmentId,
      );
    if (!recurring || !recurring.isActive) {
      throw new Error('Recurring appointment not found or inactive');
    }

    const created: AppointmentEntity[] = [];
    let remaining = count;

    if (firstSlotId && remaining > 0) {
      const first = await this.bookOccurrenceOnSlot(recurring, firstSlotId);
      if (first) {
        created.push(first);
        remaining--;
        const reloaded =
          await this.recurringAppointmentRepository.findRecurringAppointmentById(
            recurringAppointmentId,
          );
        if (reloaded) Object.assign(recurring, reloaded);
      }
    }

    let baseDate = recurring.lastGeneratedDate
      ? new Date(recurring.lastGeneratedDate)
      : this.normalizeDateOnly(recurring.startDate);

    for (let i = 0; i < remaining; i++) {
      const targetDate =
        i === 0 && !recurring.lastGeneratedDate
          ? this.normalizeDateOnly(recurring.startDate)
          : this.calculateNextOccurrence(baseDate, recurring.pattern);

      if (
        recurring.endDate &&
        targetDate > this.normalizeDateOnly(recurring.endDate)
      ) {
        break;
      }

      const appointment = await this.createOccurrenceOnDate(
        recurring,
        targetDate,
      );
      if (!appointment) break;

      created.push(appointment);
      baseDate = targetDate;

      const reloaded =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          recurringAppointmentId,
        );
      if (reloaded) Object.assign(recurring, reloaded);
    }

    this.logger.log(
      `Generated ${created.length} recurring occurrence(s) for series ${recurringAppointmentId}`,
    );

    return created;
  }

  async generateFromPattern(
    recurringPatternId: string,
    count: number,
  ): Promise<number> {
    const recurringAppointments =
      await this.recurringAppointmentRepository.findRecurringAppointmentsByPattern(
        recurringPatternId,
      );
    let totalCreated = 0;

    for (const recurring of recurringAppointments) {
      if (!recurring.isActive) continue;
      const created = await this.generateInitialOccurrences(
        recurring.id,
        count,
      );
      totalCreated += created.length;
    }

    return totalCreated;
  }

  async regenerateOccurrences(
    recurringAppointmentId: string,
    count = 3,
  ): Promise<AppointmentEntity[]> {
    return this.generateInitialOccurrences(recurringAppointmentId, count);
  }

  private async bookOccurrenceOnSlot(
    recurring: any,
    slotId: string,
  ): Promise<AppointmentEntity | null> {
    return this.dataSource.transaction(async (manager) => {
      const slot = await manager
        .createQueryBuilder(AppointmentSlotEntity, 'slot')
        .setLock('pessimistic_write')
        .where('slot.id = :id', { id: slotId })
        .getOne();

      if (!slot || slot.isBooked || slot.isBlocked) {
        this.logger.warn(`First recurring slot ${slotId} unavailable`);
        return null;
      }

      if (slot.doctorId !== recurring.doctorId) {
        this.logger.warn(`Slot doctor mismatch for recurring ${recurring.id}`);
        return null;
      }

      await manager
        .createQueryBuilder()
        .update(AppointmentSlotEntity)
        .set({
          isBooked: true,
          userId: recurring.userId ?? null,
          status: appointment_status.BOOKED,
        })
        .where('id = :id', { id: slotId })
        .andWhere('isBooked = :isBooked', { isBooked: false })
        .execute();

      const appointment = await manager.save(
        manager.create(AppointmentEntity, {
          slotId: slot.id,
          userId: recurring.userId ?? null,
          clinicId: recurring.clinicId,
          doctorId: recurring.doctorId,
          guestName: recurring.guestName ?? null,
          guestPhone: recurring.guestPhone ?? null,
          recurringAppointmentId: recurring.id,
          recurringPatternId: recurring.patternId,
          appointmentType: recurring.appointmentType,
          notes: recurring.notes ?? recurring.reason ?? null,
          bookingSource: recurring.userId ? 'USER' : 'STAFF',
          status: recurring.userId
            ? appointment_status.PENDING
            : appointment_status.CONFIRMED,
          isRecurring: true,
        }),
      );

      const day = await this.appointmentDayRepository.findDayById(
        slot.appointmentDayId,
      );
      const generatedDate = day
        ? this.normalizeDateOnly(day.date)
        : this.normalizeDateOnly(recurring.startDate);

      await this.recurringAppointmentRepository.updateRecurringAppointment(
        recurring.id,
        {
          lastGeneratedDate: generatedDate,
          totalOccurrences: (recurring.totalOccurrences || 0) + 1,
        },
      );

      return appointment;
    });
  }

  private async createOccurrenceOnDate(
    recurring: any,
    occurrenceDate: Date,
  ): Promise<AppointmentEntity | null> {
    const dateOnly = this.normalizeDateOnly(occurrenceDate);

    const appointmentDay =
      await this.appointmentDayRepository.ensureDayWithSlots(
        recurring.doctorId,
        recurring.clinicId,
        this.formatDateLocal(dateOnly),
        recurring.branchId,
      );
    if (!appointmentDay) return null;

    const desiredStart = this.normalizeTime(recurring.preferredStartTime);
    const desiredEnd = this.normalizeTime(recurring.preferredEndTime);

    let slot = desiredStart
      ? await this.appointmentSlotRepository.findSlotByDayAndTime(
          recurring.doctorId,
          recurring.clinicId,
          desiredStart,
          desiredEnd || undefined,
          appointmentDay.id,
        )
      : null;

    if (!slot) {
      const slots = await this.appointmentSlotRepository.findSlotsByDay(
        appointmentDay.id,
      );
      slot = slots.find((s) => !s.isBooked && !s.isBlocked) ?? null;
    }

    if (!slot) {
      await this.recurringAppointmentRepository.updateRecurringAppointment(
        recurring.id,
        {
          skippedOccurrences: (recurring.skippedOccurrences || 0) + 1,
        },
      );
      return null;
    }

    if (!slot.isBooked) {
      await this.appointmentSlotRepository.bookSlot(
        slot.id,
        recurring.userId ?? null,
      );
    }

    const appointment = await this.appointmentRepository.createAppointment({
      slotId: slot.id,
      userId: recurring.userId ?? null,
      clinicId: recurring.clinicId,
      doctorId: recurring.doctorId,
      guestName: recurring.guestName ?? null,
      guestPhone: recurring.guestPhone ?? null,
      recurringAppointmentId: recurring.id,
      recurringPatternId: recurring.patternId,
      appointmentType: recurring.appointmentType,
      notes: recurring.notes ?? recurring.reason ?? null,
      bookingSource: recurring.userId ? 'USER' : 'STAFF',
      status: appointment_status.PENDING,
      isRecurring: true,
    });

    await this.recurringAppointmentRepository.updateRecurringAppointment(
      recurring.id,
      {
        lastGeneratedDate: dateOnly,
        totalOccurrences: (recurring.totalOccurrences || 0) + 1,
      },
    );

    return appointment;
  }

  private normalizeDateOnly(value: Date | string): Date {
    const d = new Date(value);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  private formatDateLocal(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private normalizeTime(t?: string): string | undefined {
    if (!t) return undefined;
    const trimmed = t.trim();
    const match = trimmed.match(/(\d{1,2}):(\d{2})/);
    if (!match) return undefined;
    return `${match[1].padStart(2, '0')}:${match[2]}:00`;
  }

  private calculateNextOccurrence(currentDate: Date, pattern: any): Date {
    const next = this.normalizeDateOnly(currentDate);
    const frequency = pattern.frequency?.toUpperCase();

    switch (frequency) {
      case 'DAILY':
        next.setDate(next.getDate() + (pattern.interval || 1));
        break;
      case 'WEEKLY': {
        const intervalWeeks = pattern.interval || 1;
        next.setDate(next.getDate() + 7 * intervalWeeks);
        if (pattern.daysOfWeek?.length) {
          let attempts = 0;
          while (!pattern.daysOfWeek.includes(next.getDay()) && attempts < 14) {
            next.setDate(next.getDate() + 1);
            attempts++;
          }
        }
        break;
      }
      case 'MONTHLY':
        next.setMonth(next.getMonth() + (pattern.interval || 1));
        if (pattern.dayOfMonth) {
          next.setDate(pattern.dayOfMonth);
        }
        break;
      default:
        next.setDate(next.getDate() + (pattern.interval || 1));
    }

    return next;
  }
}
