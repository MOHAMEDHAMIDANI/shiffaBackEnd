import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { RecurringAppointmentRepository } from '../repositories/recurringAppointment.repository';
import { AppointmentRepository } from '../repositories/appointment.repository';
import { AppointmentSlotRepository } from '../repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { appointment_status } from 'src/common/enum/all.enum';

/**
 * Processor for recurring appointment generation via BullMQ
 * Handles jobs on the 'appointment-generation' queue
 */
@Processor('appointment-generation')
@Injectable()
export class RecurringGenerationProcessor extends WorkerHost {
    private readonly logger = new Logger(RecurringGenerationProcessor.name);

    constructor(
        private readonly recurringAppointmentRepository: RecurringAppointmentRepository,
        private readonly appointmentRepository: AppointmentRepository,
        private readonly appointmentSlotRepository: AppointmentSlotRepository,
        private readonly appointmentDayRepository: AppointmentDayRepository,
    ) {
        super();
    }

    /**
     * Generate initial recurring appointment occurrences (first 2 instances immediately)
     * Job name: 'generate-recurring-initial'
     */
    async process(job: Job<{ recurringAppointmentId: string; count: number }>) {
        if (job.name === 'generate-recurring-initial') {
            return this.generateRecurringInitial(job);
        }

        if (job.name === 'generate-availability-lookahead') {
            return this.generateAvailabilityLookahead(job as Job<any>);
        }
    }

    private async generateAvailabilityLookahead(job: Job<{ doctorId: string; clinicId: string; branchId?: string; startDate: string; daysAhead: number; slotDays: number }>) {
        const { doctorId, clinicId, branchId, startDate, daysAhead = 14, slotDays = 3 } = job.data;
        this.logger.log(`Processing availability lookahead for doctor=${doctorId} clinic=${clinicId} start=${startDate} daysAhead=${daysAhead} slotDays=${slotDays}`);

        try {
            const start = new Date(startDate);
            start.setHours(0,0,0,0);
            const end = new Date(start);
            end.setDate(end.getDate() + Math.max(0, (daysAhead - 1)));

            // Generate days across the requested range (idempotent)
            await this.appointmentDayRepository.generateDaysForDateRange(
                doctorId,
                clinicId,
                start,
                end,
                undefined,
                undefined,
                undefined,
                branchId,
            );

            // Ensure slots for the next `slotDays` days
            for (let i = 0; i < slotDays; i++) {
                const d = new Date(start);
                d.setDate(d.getDate() + i);
                await this.appointmentDayRepository.ensureDayWithSlots(doctorId, clinicId, d, branchId);
            }

            this.logger.log(`Availability lookahead completed for doctor=${doctorId}`);
            return { success: true };
        } catch (err) {
            this.logger.error(`Availability lookahead failed for doctor=${doctorId}: ${err?.message || err}`);
            throw err;
        }
    }

    private async generateRecurringInitial(job: Job<{ recurringAppointmentId: string; count: number }>) {
        const { recurringAppointmentId, count } = job.data;
        this.logger.log(`Processing generate-recurring-initial for ${recurringAppointmentId}, count: ${count}`);

        try {
            const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
            if (!recurring) {
                this.logger.error(`Recurring appointment ${recurringAppointmentId} not found`);
                return { success: false, error: 'Recurring appointment not found' };
            }

            const createdAppointments = [];

            // generate sequential occurrences
            let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);
            for (let i = 0; i < count; i++) {
                try {
                    const result = await this.generateNextOccurrence(recurring, baseDate);
                    if (result && result.appointment) {
                        createdAppointments.push(result.appointment);
                        // advance baseDate to the generated date
                        baseDate = new Date(result.generatedDate);
                    } else {
                        // if nothing created (e.g. endDate reached), stop
                        break;
                    }
                } catch (err) {
                    this.logger.error(`Error generating occurrence ${i + 1}: ${err?.message || err}`);
                }
            }

            this.logger.log(`Successfully generated ${createdAppointments.length} initial occurrences for recurring ${recurringAppointmentId}`);

            return {
                success: true,
                generatedCount: createdAppointments.length,
                appointmentIds: createdAppointments.map(a => a.id),
            };
        } catch (err) {
            this.logger.error(`Error in generate-recurring-initial: ${err.message}`);
            throw err;
        }
    }

    /**
     * Generate next occurrence of a recurring appointment
     */
    private async generateNextOccurrence(recurring: any, fromDate: Date): Promise<{ appointment?: any; generatedDate?: Date } | null> {
        // Calculate next occurrence date using provided base date
        const nextDate = this.calculateNextOccurrence(fromDate, recurring.pattern);

        // Check end date
        if (recurring.endDate && nextDate > new Date(recurring.endDate)) {
            this.logger.debug(`Next date ${nextDate} exceeds end date ${recurring.endDate}`);
            return null;
        }

        // Ensure appointment day and slots exist using branch defaults
        const appointmentDay = await this.appointmentDayRepository.ensureDayWithSlots(
            recurring.doctorId,
            recurring.clinicId,
            nextDate,
            recurring.branchId,
        );

        // Helper: normalize time string to HH:MM:SS
        const normalizeTime = (t?: string) => {
            if (!t) return null;
            if (/^\d{1,2}:\d{2}$/.test(t)) return `${t}:00`;
            if (/^\d{1,2}:\d{2}:\d{2}$/.test(t)) return t;
            return t;
        };

        const desiredStart = normalizeTime(recurring.preferredStartTime);

        // Try to find matching slot by preferred start time
        let slot = null;
        if (desiredStart) {
            slot = await this.appointmentSlotRepository.findSlotByDayAndTime(
                recurring.doctorId,
                recurring.clinicId,
                desiredStart,
                normalizeTime(recurring.preferredEndTime) || undefined,
                appointmentDay.id,
            );
        }

        // If no exact preferred slot, pick the first available slot for the day
        if (!slot) {
            const slots = await this.appointmentSlotRepository.findSlotsByDay(appointmentDay.id);
            slot = slots.find(s => !s.isBooked && !s.isBlocked);
        }

        if (!slot) {
            this.logger.debug(`No available slot found for recurring ${recurring.id} on ${nextDate}`);
            // update skipped occurrences count
            await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
                skippedOccurrences: (recurring.skippedOccurrences || 0) + 1,
            });
            return null;
        }

        // Attempt to book the slot for the recurring user (idempotent if already booked by same user)
        try {
            if (!slot.isBooked) {
                await this.appointmentSlotRepository.bookSlot(slot.id, recurring.userId);
            }
        } catch (err) {
            // if booking failed (race), try to pick another available slot or skip
            this.logger.warn(`Failed to book slot ${slot.id}: ${err?.message || err}`);
            const altSlots = await this.appointmentSlotRepository.findSlotsByDay(appointmentDay.id);
            const alt = altSlots.find(s => !s.isBooked && !s.isBlocked && s.id !== slot.id);
            if (alt) {
                slot = alt;
                await this.appointmentSlotRepository.bookSlot(slot.id, recurring.userId);
            } else {
                await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
                    skippedOccurrences: (recurring.skippedOccurrences || 0) + 1,
                });
                return null;
            }
        }

        // Create appointment linked to recurring series
        const appointment = await this.appointmentRepository.createAppointment({
            slotId: slot.id,
            userId: recurring.userId,
            clinicId: recurring.clinicId,
            doctorId: recurring.doctorId,
            recurringAppointmentId: recurring.id,
            appointmentType: recurring.appointmentType,
            notes: recurring.notes,
            status: appointment_status.PENDING,
        });

        // Update recurring appointment's lastGeneratedDate and totals
        await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
            lastGeneratedDate: nextDate,
            totalOccurrences: (recurring.totalOccurrences || 0) + 1,
        });

        this.logger.debug(`Created appointment ${appointment.id} for recurring ${recurring.id} on ${nextDate}`);

        return { appointment, generatedDate: nextDate };
    }

    /**
     * Calculate next occurrence date based on pattern
     */
    private calculateNextOccurrence(currentDate: Date, pattern: any): Date {
        const next = new Date(currentDate);

        switch (pattern.frequency?.toUpperCase()) {
            case 'DAILY':
                next.setDate(next.getDate() + (pattern.interval || 1));
                break;

            case 'WEEKLY':
                // Find next matching day of week
                next.setDate(next.getDate() + 1);
                while (pattern.daysOfWeek && !pattern.daysOfWeek.includes(next.getDay())) {
                    next.setDate(next.getDate() + 1);
                }
                break;

            case 'MONTHLY':
                next.setMonth(next.getMonth() + (pattern.interval || 1));
                if (pattern.dayOfMonth) {
                    next.setDate(pattern.dayOfMonth);
                }
                break;

            default:
                // Default to daily if no frequency
                next.setDate(next.getDate() + 1);
        }

        return next;
    }
}
