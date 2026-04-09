import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { RecurringAppointmentRepository } from '../repositories/recurringAppointment.repository';
import { AppointmentRepository } from '../repositories/appointment.repository';
import { AppointmentSlotRepository } from '../repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { appointment_status } from 'src/common/enum/all.enum';
import { PgBoss } from 'pg-boss';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';

@Injectable()
export class RecurringGenerationWorker implements OnModuleInit {
    private readonly logger = new Logger(RecurringGenerationWorker.name);

    constructor(
        private readonly recurringAppointmentRepository: RecurringAppointmentRepository,
        private readonly appointmentRepository: AppointmentRepository,
        private readonly appointmentSlotRepository: AppointmentSlotRepository,
        private readonly appointmentDayRepository: AppointmentDayRepository,
        @InjectPgBoss() private readonly boss: PgBoss,
    ) {}

    async onModuleInit() {
        this.logger.log('Registering pg-boss worker for appointment-generation');
        
        // Register work for 'appointment-generation' queue
        await this.boss.work('appointment-generation', async (jobs: any[]) => {
      for (const job of jobs) {
        const { name, data } = job;
        this.logger.log(`Processing job: ${name} (pg-boss job ID: ${job.id})`);

        try {
          switch (name) {
            case 'generate-recurring-initial':
              await this.generateRecurringInitial(data);
              break;

            case 'generate-availability-lookahead':
              await this.generateAvailabilityLookahead(data);
              break;

            case 'generate-recurring':
              await this.generateRecurring(data);
              break;

            case 'regenerate-recurring':
              await this.regenerateRecurring(data);
              break;

            default:
              this.logger.warn(`Unknown job name: ${name}`);
          }
        } catch (error) {
          this.logger.error(`Error processing job ${name}: ${error?.message || error}`, error.stack);
          throw error;
        }
      }
    });

    await this.boss.work('generate-recurring-initial', async (jobs: any[]) => {
      for (const job of jobs) await this.generateRecurringInitial(job.data);
    });
    await this.boss.work('generate-availability-lookahead', async (jobs: any[]) => {
      for (const job of jobs) await this.generateAvailabilityLookahead(job.data);
    });
    await this.boss.work('generate-recurring', async (jobs: any[]) => {
      for (const job of jobs) await this.generateRecurring(job.data);
    });
    await this.boss.work('regenerate-recurring', async (jobs: any[]) => {
      for (const job of jobs) await this.regenerateRecurring(job.data);
    });
    }

    private async generateAvailabilityLookahead(data: {
        doctorId: string;
        clinicId: string;
        branchId?: string;
        startDate: string;
        daysAhead: number;
        slotDays: number;
    }) {
        const { doctorId, clinicId, branchId, startDate, daysAhead = 14, slotDays = 3 } = data;

        this.logger.log(`Processing availability lookahead for doctor=${doctorId} clinic=${clinicId} start=${startDate}`);

        try {
            const start = new Date(startDate);
            start.setHours(0, 0, 0, 0);

            const end = new Date(start);
            end.setDate(end.getDate() + Math.max(0, (daysAhead - 1)));

            const generatedDays = await this.appointmentDayRepository.generateDaysForDateRange(
                doctorId,
                clinicId,
                start,
                end,
                undefined,
                undefined,
                undefined,
                branchId,
            );

            let slotsGenerated = 0;
            for (let i = 0; i < slotDays; i++) {
                const slotDate = new Date(start);
                slotDate.setDate(slotDate.getDate() + i);

                try {
                    const ensuredDay = await this.appointmentDayRepository.ensureDayWithSlots(
                        doctorId,
                        clinicId,
                        this.formatDateLocal(slotDate),
                        branchId,
                    );
                    if (ensuredDay) slotsGenerated++;
                } catch (err) {
                    this.logger.error(`Failed to ensure slots for ${this.formatDateLocal(slotDate)}: ${err?.message}`);
                }
            }

            return { success: true, daysGenerated: generatedDays.length, slotDaysGenerated: slotsGenerated };
        } catch (err) {
            this.logger.error(`Availability lookahead failed: ${err?.message}`, err.stack);
            throw err;
        }
    }

    private async generateRecurringInitial(data: { recurringAppointmentId: string; count: number }) {
        const { recurringAppointmentId, count } = data;
        try {
            const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
            if (!recurring || !recurring.isActive) return { success: false, error: 'Inactive or not found' };

            const createdAppointments = [];
            let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);

            for (let i = 0; i < count; i++) {
                const result = await this.generateNextOccurrence(recurring, baseDate);
                if (result && result.appointment) {
                    createdAppointments.push(result.appointment);
                    baseDate = new Date(result.generatedDate);
                } else break;
            }

            return { success: true, generatedCount: createdAppointments.length };
        } catch (err) {
            this.logger.error(`generate-recurring-initial failed: ${err.message}`);
            throw err;
        }
    }

    private async generateRecurring(data: { recurringPatternId: string; count: number }) {
        const { recurringPatternId, count } = data;
        try {
            const recurringAppointments = await this.recurringAppointmentRepository.findRecurringAppointmentsByPattern(recurringPatternId);
            let totalCreated = 0;

            for (const recurring of recurringAppointments) {
                if (!recurring.isActive) continue;
                let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);

                for (let i = 0; i < count; i++) {
                    const result = await this.generateNextOccurrence(recurring, baseDate);
                    if (result && result.appointment) {
                        totalCreated++;
                        baseDate = new Date(result.generatedDate);
                    } else break;
                }
            }
            return { success: true, generatedCount: totalCreated };
        } catch (err) {
            this.logger.error(`generate-recurring failed: ${err.message}`);
            throw err;
        }
    }

    private async regenerateRecurring(data: { recurringAppointmentId: string }) {
        const { recurringAppointmentId } = data;
        try {
            const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
            if (!recurring || !recurring.isActive) return { success: false };

            let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);
            let createdCount = 0;

            for (let i = 0; i < 3; i++) {
                const result = await this.generateNextOccurrence(recurring, baseDate);
                if (result && result.appointment) {
                    createdCount++;
                    baseDate = new Date(result.generatedDate);
                } else break;
            }
            return { success: true, generatedCount: createdCount };
        } catch (err) {
            this.logger.error(`regenerate-recurring failed: ${err.message}`);
            throw err;
        }
    }

    private formatDateLocal(date: Date): string {
        return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    }

    private async generateNextOccurrence(recurring: any, fromDate: Date) {
        const nextDate = this.calculateNextOccurrence(fromDate, recurring.pattern);
        if (recurring.endDate && nextDate > new Date(recurring.endDate)) return null;

        const appointmentDay = await this.appointmentDayRepository.ensureDayWithSlots(
            recurring.doctorId, recurring.clinicId, this.formatDateLocal(nextDate), recurring.branchId,
        );
        if (!appointmentDay) return null;

        const normalizeTime = (t?: string) => t && (/^\d{1,2}:\d{2}$/.test(t) ? `${t}:00` : t);
        const desiredStart = normalizeTime(recurring.preferredStartTime);

        let slot = desiredStart ? await this.appointmentSlotRepository.findSlotByDayAndTime(
            recurring.doctorId, recurring.clinicId, desiredStart, normalizeTime(recurring.preferredEndTime) || undefined, appointmentDay.id,
        ) : null;

        if (!slot) {
            const slots = await this.appointmentSlotRepository.findSlotsByDay(appointmentDay.id);
            slot = slots.find(s => !s.isBooked && !s.isBlocked);
        }

        if (!slot) {
            await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
                skippedOccurrences: (recurring.skippedOccurrences || 0) + 1,
            });
            return null;
        }

        if (!slot.isBooked) await this.appointmentSlotRepository.bookSlot(slot.id, recurring.userId);

        const appointment = await this.appointmentRepository.createAppointment({
            slotId: slot.id, userId: recurring.userId, clinicId: recurring.clinicId, doctorId: recurring.doctorId,
            recurringAppointmentId: recurring.id, recurringPatternId: recurring.patternId,
            appointmentType: recurring.appointmentType, notes: recurring.notes,
            status: appointment_status.PENDING, isRecurring: true,
        });

        await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
            lastGeneratedDate: nextDate, totalOccurrences: (recurring.totalOccurrences || 0) + 1,
        });

        return { appointment, generatedDate: nextDate };
    }

    private calculateNextOccurrence(currentDate: Date, pattern: any): Date {
        const next = new Date(currentDate);
        switch (pattern.frequency?.toUpperCase()) {
            case 'DAILY': next.setDate(next.getDate() + (pattern.interval || 1)); break;
            case 'WEEKLY':
                next.setDate(next.getDate() + 1);
                let attempts = 0;
                while (pattern.daysOfWeek && !pattern.daysOfWeek.includes(next.getDay()) && attempts < 7) {
                    next.setDate(next.getDate() + 1);
                    attempts++;
                }
                break;
            case 'MONTHLY':
                next.setMonth(next.getMonth() + (pattern.interval || 1));
                if (pattern.dayOfMonth) next.setDate(pattern.dayOfMonth);
                break;
            default: next.setDate(next.getDate() + 1);
        }
        return next;
    }
}
