import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

/**
 * Scheduler to lazy-generate appointment days and slots
 * 
 * Strategy:
 * - Days: Generate 14 days ahead for all doctors who don't have appointment days scheduled
 * - Slots: Generate slots for the next 3 days from today for all doctors
 * 
 * This ensures the calendar always has availability data without forcing pre-generation on startup
 */
@Injectable()
export class AvailabilityLookaheadScheduler {
    private readonly logger = new Logger(AvailabilityLookaheadScheduler.name);

    constructor(
        private readonly doctorRepository: DoctorRepository,
        private readonly appointmentDayRepository: AppointmentDayRepository,
        @InjectQueue('appointment-generation') private readonly queue: Queue,
    ) { }

    /**
     * Run every 2 hours to ensure adequate availability lookahead
     * Generates missing days/slots lazily without pre-loading everything
     */
    @Cron(CronExpression.EVERY_2_HOURS)
    async maintainAvailabilityLookahead() {
        this.logger.log('Starting availability lookahead maintenance');

        try {
            // Get all verified/active doctors
            const doctors = await this.doctorRepository.findAllActive();

            this.logger.debug(`Found ${doctors.length} active doctors for lookahead generation`);

            // Instead of generating inline, enqueue lookahead jobs per doctor.
            // Worker will perform idempotent generation (days and slots) asynchronously.
            for (const doctor of doctors) {
                try {
                    // determine clinic from primary branch or associations
                    const clinicId = doctor.primaryBranch?.clinicId || doctor.associations?.[0]?.branch?.clinicId;
                    const branchId = doctor.primaryBranchId || (doctor.associations?.[0]?.branch?.id);
                    if (!clinicId) {
                        this.logger.warn(`Doctor ${doctor.id} has no clinic assigned; skipping enqueue`);
                        continue;
                    }

                    const payload = {
                        doctorId: doctor.id,
                        clinicId,
                        branchId,
                        startDate: new Date().toISOString().split('T')[0],
                        daysAhead: 14,
                        slotDays: 3,
                    };

                    await this.queue.add('generate-availability-lookahead', payload, { removeOnComplete: true, removeOnFail: true });
                    this.logger.debug(`Enqueued lookahead generation for doctor ${doctor.id}`);
                } catch (err) {
                    this.logger.error(`Error enqueueing availability job for doctor ${doctor.id}: ${err?.message || err}`);
                }
            }

            this.logger.log('Availability lookahead maintenance completed');
        } catch (err) {
            this.logger.error(`Error during availability lookahead maintenance: ${err?.message || err}`);
        }
    }

    /**
     * Ensure a doctor has availability days and slots for lookahead period
     */
    private async ensureDoctorAvailability(doctor: any) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        // Phase 1: Ensure 14 days ahead have appointment days (if they don't exist)
        const daysAheadPeriod = new Date(today);
        daysAheadPeriod.setDate(daysAheadPeriod.getDate() + 14);

        this.logger.debug(`Ensuring days for doctor ${doctor.id} from ${today.toISOString().split('T')[0]} to ${daysAheadPeriod.toISOString().split('T')[0]}`);

        // Get clinic and branch for defaults
        const clinicId = doctor.clinic?.id;
        const branchId = doctor.primaryBranchId || (doctor.associations?.[0]?.branch?.id);

        if (!clinicId) {
            this.logger.warn(`Doctor ${doctor.id} has no clinic assigned; skipping lookahead`);
            return;
        }

        // Generate days for the 14-day period (this will skip days that already exist)
        const generatedDays = await this.appointmentDayRepository.generateDaysForDateRange(
            doctor.id,
            clinicId,
            today,
            daysAheadPeriod,
            undefined, // use branch defaults
            undefined,
            undefined,
            branchId, // pass branch ID for defaults
        );

        this.logger.debug(`Generated/ensured ${generatedDays.length} appointment days for doctor ${doctor.id}`);

        // Phase 2: Ensure next 3 days have slots (even if days already existed, slots might be missing)
        const slotGenerationEnd = new Date(today);
        slotGenerationEnd.setDate(slotGenerationEnd.getDate() + 3);

        this.logger.debug(`Ensuring slots for doctor ${doctor.id} for next 3 days (${today.toISOString().split('T')[0]} to ${slotGenerationEnd.toISOString().split('T')[0]})`);

        let currentDate = new Date(today);
        let slotsGenerated = 0;

        while (currentDate <= slotGenerationEnd) {
            try {
                // ensureDayWithSlots will create day if missing and generate slots if missing
                const day = await this.appointmentDayRepository.ensureDayWithSlots(
                    doctor.id,
                    clinicId,
                    currentDate,
                    branchId,
                );
                slotsGenerated++;
                this.logger.debug(`Ensured slots for doctor ${doctor.id} on ${currentDate.toISOString().split('T')[0]} (day id: ${day.id})`);
            } catch (err) {
                this.logger.error(`Failed to ensure slots for doctor ${doctor.id} on ${currentDate.toISOString().split('T')[0]}: ${err?.message || err}`);
            }

            currentDate.setDate(currentDate.getDate() + 1);
        }

        this.logger.debug(`Completed slot generation for ${slotsGenerated} days for doctor ${doctor.id}`);
    }
}
