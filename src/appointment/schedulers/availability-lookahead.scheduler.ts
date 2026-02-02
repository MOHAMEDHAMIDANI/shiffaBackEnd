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
    private isRunning = false;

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
        if (this.isRunning) {
            this.logger.warn('Previous lookahead maintenance still running, skipping this run');
            return;
        }

        this.isRunning = true;
        this.logger.log('Starting availability lookahead maintenance');

        try {
            // Get all verified/active doctors
            const doctors = await this.doctorRepository.findAllActive();

            this.logger.log(`Found ${doctors.length} active doctors for lookahead generation`);

            let enqueued = 0;
            let skipped = 0;

            for (const doctor of doctors) {
                try {
                    // Determine clinic and branch from doctor associations
                    let clinicId: string | undefined;
                    let branchId: string | undefined;

                    // Try primary branch first
                    if (doctor.primaryBranch && doctor.primaryBranch.clinicId) {
                        clinicId = doctor.primaryBranch.clinicId;
                        branchId = doctor.primaryBranchId;
                    }
                    // Fallback to first association
                    else if (doctor.associations && doctor.associations.length > 0) {
                        const firstAssoc = doctor.associations[0];
                        if (firstAssoc.branch) {
                            clinicId = firstAssoc.branch.clinicId;
                            branchId = firstAssoc.branch.id;
                        }
                    }

                    if (!clinicId) {
                        this.logger.debug(`Doctor ${doctor.id} has no clinic/branch assigned; skipping`);
                        skipped++;
                        continue;
                    }

                    const today = new Date();
                    today.setHours(0, 0, 0, 0);

                    const payload = {
                        doctorId: doctor.id,
                        clinicId,
                        branchId,
                        startDate: today.toISOString().split('T')[0],
                        daysAhead: 14,
                        slotDays: 3,
                    };

                    await this.queue.add('generate-availability-lookahead', payload, {
                        removeOnComplete: true,
                        removeOnFail: false,
                        attempts: 3,
                        backoff: {
                            type: 'exponential',
                            delay: 2000,
                        },
                    });

                    enqueued++;
                    this.logger.debug(`Enqueued lookahead generation for doctor ${doctor.id}`);
                } catch (err) {
                    this.logger.error(`Error enqueueing availability job for doctor ${doctor.id}: ${err?.message || err}`);
                }
            }

            this.logger.log(`Availability lookahead maintenance completed: ${enqueued} jobs enqueued, ${skipped} doctors skipped`);
        } catch (err) {
            this.logger.error(`Error during availability lookahead maintenance: ${err?.message || err}`, err.stack);
        } finally {
            this.isRunning = false;
        }
    }

    /**
     * Manual trigger for testing or immediate generation
     * Can be called via API endpoint if needed
     */
    async triggerManualGeneration(doctorId: string, clinicId: string, branchId?: string) {
        this.logger.log(`Manual trigger for doctor ${doctorId}`);

        try {
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const payload = {
                doctorId,
                clinicId,
                branchId,
                startDate: today.toISOString().split('T')[0],
                daysAhead: 14,
                slotDays: 3,
            };

            const job = await this.queue.add('generate-availability-lookahead', payload, {
                removeOnComplete: true,
                removeOnFail: false,
                priority: 1, // Higher priority for manual triggers
            });

            this.logger.log(`Manual generation job enqueued: ${job.id}`);
            return { success: true, jobId: job.id };
        } catch (err) {
            this.logger.error(`Error in manual generation: ${err?.message || err}`);
            throw err;
        }
    }

    /**
     * Health check - verify queue is working
     */
    async checkQueueHealth(): Promise<{
        isHealthy: boolean;
        activeJobs: number;
        waitingJobs: number;
        failedJobs: number;
    }> {
        try {
            const [active, waiting, failed] = await Promise.all([
                this.queue.getActiveCount(),
                this.queue.getWaitingCount(),
                this.queue.getFailedCount(),
            ]);

            const isHealthy = active < 100 && waiting < 1000; // Arbitrary thresholds

            return {
                isHealthy,
                activeJobs: active,
                waitingJobs: waiting,
                failedJobs: failed,
            };
        } catch (err) {
            this.logger.error(`Error checking queue health: ${err?.message || err}`);
            return {
                isHealthy: false,
                activeJobs: 0,
                waitingJobs: 0,
                failedJobs: 0,
            };
        }
    }
}