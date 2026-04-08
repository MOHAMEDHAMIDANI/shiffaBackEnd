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
@Processor('appointment-generation', {
    stalledInterval: 60000,
    maxStalledCount: 2,
    lockDuration: 60000,
    lockRenewTime: 30000,
})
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
     * Main process method - routes jobs to appropriate handlers
     */
    async process(job: Job) {
        this.logger.log(`Processing job: ${job.name} (ID: ${job.id})`);

        try {
            switch (job.name) {
                case 'generate-recurring-initial':
                    return await this.generateRecurringInitial(job as Job<{ recurringAppointmentId: string; count: number }>);

                case 'generate-availability-lookahead':
                    return await this.generateAvailabilityLookahead(job as Job<{
                        doctorId: string;
                        clinicId: string;
                        branchId?: string;
                        startDate: string;
                        daysAhead: number;
                        slotDays: number;
                    }>);

                case 'generate-recurring':
                    return await this.generateRecurring(job as Job<{ recurringPatternId: string; count: number }>);

                case 'regenerate-recurring':
                    return await this.regenerateRecurring(job as Job<{ recurringAppointmentId: string }>);

                default:
                    this.logger.warn(`Unknown job name: ${job.name}`);
                    return { success: false, error: 'Unknown job type' };
            }
        } catch (error) {
            this.logger.error(`Error processing job ${job.name}: ${error?.message || error}`, error.stack);
            throw error;
        }
    }

    /**
     * Generate availability lookahead for a doctor
     * Creates appointment days and slots for future dates
     */
    private async generateAvailabilityLookahead(job: Job<{
        doctorId: string;
        clinicId: string;
        branchId?: string;
        startDate: string;
        daysAhead: number;
        slotDays: number;
    }>) {
        const { doctorId, clinicId, branchId, startDate, daysAhead = 14, slotDays = 3 } = job.data;

        this.logger.log(`Processing availability lookahead for doctor=${doctorId} clinic=${clinicId} start=${startDate} daysAhead=${daysAhead} slotDays=${slotDays}`);

        try {
            const start = new Date(startDate);
            start.setHours(0, 0, 0, 0);

            const end = new Date(start);
            end.setDate(end.getDate() + Math.max(0, (daysAhead - 1)));

            this.logger.debug(`Generating days from ${start.toISOString().split('T')[0]} to ${end.toISOString().split('T')[0]}`);

            // Phase 1: Generate appointment days (without slots) for the entire range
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

            this.logger.log(`Generated/ensured ${generatedDays.length} appointment days`);

            // Phase 2: Ensure slots exist for the next N days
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
                    if (!ensuredDay) {
                        continue;
                    }
                    slotsGenerated++;
                    this.logger.debug(`Ensured slots for ${this.formatDateLocal(slotDate)}`);
                } catch (err) {
                    this.logger.error(`Failed to ensure slots for ${this.formatDateLocal(slotDate)}: ${err?.message || err}`);
                }
            }

            this.logger.log(`Availability lookahead completed: ${generatedDays.length} days, ${slotsGenerated} days with slots`);

            return {
                success: true,
                daysGenerated: generatedDays.length,
                slotDaysGenerated: slotsGenerated,
            };
        } catch (err) {
            this.logger.error(`Availability lookahead failed for doctor=${doctorId}: ${err?.message || err}`, err.stack);
            throw err;
        }
    }

    /**
     * Generate initial recurring appointment occurrences (first 2 instances immediately)
     */
    private async generateRecurringInitial(job: Job<{ recurringAppointmentId: string; count: number }>) {
        const { recurringAppointmentId, count } = job.data;
        this.logger.log(`Processing generate-recurring-initial for ${recurringAppointmentId}, count: ${count}`);

        try {
            const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
            if (!recurring) {
                this.logger.error(`Recurring appointment ${recurringAppointmentId} not found`);
                return { success: false, error: 'Recurring appointment not found' };
            }

            if (!recurring.isActive) {
                this.logger.warn(`Recurring appointment ${recurringAppointmentId} is not active`);
                return { success: false, error: 'Recurring appointment is not active' };
            }

            const createdAppointments = [];

            // Generate sequential occurrences
            let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);

            for (let i = 0; i < count; i++) {
                try {
                    const result = await this.generateNextOccurrence(recurring, baseDate);
                    if (result && result.appointment) {
                        createdAppointments.push(result.appointment);
                        baseDate = new Date(result.generatedDate);
                    } else {
                        this.logger.debug(`No more occurrences to generate (reached end date or no slots)`);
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
            this.logger.error(`Error in generate-recurring-initial: ${err.message}`, err.stack);
            throw err;
        }
    }

    /**
     * Generate more occurrences for an existing recurring pattern
     */
    private async generateRecurring(job: Job<{ recurringPatternId: string; count: number }>) {
        const { recurringPatternId, count } = job.data;
        this.logger.log(`Generating ${count} more occurrences for pattern ${recurringPatternId}`);

        try {
            // Find recurring appointments using this pattern
            const recurringAppointments = await this.recurringAppointmentRepository.findRecurringAppointmentsByPattern(recurringPatternId);

            if (!recurringAppointments.length) {
                this.logger.warn(`No recurring appointments found for pattern ${recurringPatternId}`);
                return { success: false, error: 'No recurring appointments found' };
            }

            const results = [];
            for (const recurring of recurringAppointments) {
                if (!recurring.isActive) continue;

                let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);

                for (let i = 0; i < count; i++) {
                    const result = await this.generateNextOccurrence(recurring, baseDate);
                    if (result && result.appointment) {
                        results.push(result.appointment);
                        baseDate = new Date(result.generatedDate);
                    } else {
                        break;
                    }
                }
            }

            return { success: true, generatedCount: results.length };
        } catch (err) {
            this.logger.error(`Error in generate-recurring: ${err.message}`, err.stack);
            throw err;
        }
    }

    /**
     * Regenerate future occurrences for a resumed recurring appointment
     */
    private async regenerateRecurring(job: Job<{ recurringAppointmentId: string }>) {
        const { recurringAppointmentId } = job.data;
        this.logger.log(`Regenerating occurrences for resumed recurring ${recurringAppointmentId}`);

        try {
            const recurring = await this.recurringAppointmentRepository.findRecurringAppointmentById(recurringAppointmentId);
            if (!recurring || !recurring.isActive) {
                return { success: false, error: 'Recurring appointment not found or inactive' };
            }

            // Generate next 3 occurrences
            const count = 3;
            const createdAppointments = [];
            let baseDate = recurring.lastGeneratedDate ? new Date(recurring.lastGeneratedDate) : new Date(recurring.startDate);

            for (let i = 0; i < count; i++) {
                const result = await this.generateNextOccurrence(recurring, baseDate);
                if (result && result.appointment) {
                    createdAppointments.push(result.appointment);
                    baseDate = new Date(result.generatedDate);
                } else {
                    break;
                }
            }

            return { success: true, generatedCount: createdAppointments.length };
        } catch (err) {
            this.logger.error(`Error in regenerate-recurring: ${err.message}`, err.stack);
            throw err;
        }
    }
    private formatDateLocal(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    /**
     * Generate next occurrence of a recurring appointment
     */
    private async generateNextOccurrence(recurring: any, fromDate: Date): Promise<{ appointment?: any; generatedDate?: Date } | null> {
        // Calculate next occurrence date using provided base date
        const nextDate = this.calculateNextOccurrence(fromDate, recurring.pattern);

        // Check end date
        if (recurring.endDate && nextDate > new Date(recurring.endDate)) {
            this.logger.debug(`Next date ${nextDate.toISOString().split('T')[0]} exceeds end date ${recurring.endDate}`);
            return null;
        }

        // Ensure appointment day and slots exist using branch defaults
        const appointmentDay = await this.appointmentDayRepository.ensureDayWithSlots(
            recurring.doctorId,
            recurring.clinicId,
            this.formatDateLocal(nextDate),
            recurring.branchId,
        );

        if (!appointmentDay) {
            this.logger.debug(`Skipping occurrence for past date ${nextDate.toISOString().split('T')[0]}`);
            return null;
        }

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
            this.logger.debug(`No available slot found for recurring ${recurring.id} on ${nextDate.toISOString().split('T')[0]}`);
            // Update skipped occurrences count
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
            // If booking failed (race), try to pick another available slot or skip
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
            recurringPatternId: recurring.patternId,
            appointmentType: recurring.appointmentType,
            notes: recurring.notes,
            status: appointment_status.PENDING,
            isRecurring: true,
        });

        // Update recurring appointment's lastGeneratedDate and totals
        await this.recurringAppointmentRepository.updateRecurringAppointment(recurring.id, {
            lastGeneratedDate: nextDate,
            totalOccurrences: (recurring.totalOccurrences || 0) + 1,
        });

        this.logger.debug(`Created appointment ${appointment.id} for recurring ${recurring.id} on ${nextDate.toISOString().split('T')[0]}`);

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
                let attempts = 0;
                while (pattern.daysOfWeek && !pattern.daysOfWeek.includes(next.getDay()) && attempts < 7) {
                    next.setDate(next.getDate() + 1);
                    attempts++;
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