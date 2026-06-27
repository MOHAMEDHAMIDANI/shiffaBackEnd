import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss, Job } from 'pg-boss';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ServiceRequestOccurrenceEntity } from '../entity/service_request_occurrence.entity';
import { occurrence_status } from 'src/common/enum/all.enum';

interface ServiceRequestReminderJobData {
  occurrenceId: string;
  minutesAway: number;
  scheduledFireTime: number;
}

interface ServiceRequestEscalationJobData {
  occurrenceId: string;
  scheduledFireTime: number;
}

@Injectable()
export class ServiceRequestWorker implements OnModuleInit {
  private readonly logger = new Logger(ServiceRequestWorker.name);

  constructor(
    @InjectPgBoss() private readonly boss: PgBoss,
    @InjectRepository(ServiceRequestOccurrenceEntity)
    private readonly occurrenceRepo: Repository<ServiceRequestOccurrenceEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit() {
    await this.boss.work('service-request-reminder', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      await this.handleReminderJob(jobArray);
    });

    await this.boss.work('service-request-escalation', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      await this.handleEscalationJob(jobArray);
    });

    await this.boss.work('medication-dose-alert', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      await this.handleMedicationDoseJob(jobArray);
    });

    this.logger.log(
      'ServiceRequestWorker initialized for reminders, escalations, and medication doses',
    );
  }

  private async handleReminderJob(jobs: Job<ServiceRequestReminderJobData>[]) {
    for (const job of jobs) {
      try {
        const { occurrenceId, minutesAway, scheduledFireTime } = job.data;
        this.logger.log(
          `[REMINDER] Processing job ${job.id} for occurrence ${occurrenceId}, minutesAway=${minutesAway}`,
        );

        const ageMs = Date.now() - scheduledFireTime;
        if (ageMs > 10 * 60 * 1000) {
          this.logger.warn(
            `[REMINDER] Stale job ${job.id} for ${occurrenceId} (age=${Math.round(ageMs / 1000)}s), skipping.`,
          );
          continue;
        }

        const occ = await this.occurrenceRepo.findOne({
          where: { id: occurrenceId },
          relations: ['serviceRequest', 'serviceRequest.patient'],
        });

        if (!occ) {
          this.logger.warn(
            `[REMINDER] Occurrence ${occurrenceId} not found, skipping.`,
          );
          continue;
        }
        if (occ.status !== occurrence_status.PENDING) {
          this.logger.debug(
            `[REMINDER] Occurrence ${occurrenceId} status=${occ.status}, not PENDING. Skipping.`,
          );
          continue;
        }

        if (occ.reminderSent) {
          this.logger.debug(
            `[REMINDER] Occurrence ${occurrenceId} reminder already sent. Skipping.`,
          );
          continue;
        }

        const req = occ.serviceRequest;
        if (!req) {
          this.logger.warn(
            `[REMINDER] Occurrence ${occurrenceId} has no serviceRequest relation. Skipping.`,
          );
          continue;
        }

        // Ensure the scheduledAt time still aligns (in case it was updated without proper job cancelling)
        const expectedFireTime =
          occ.scheduledAt.getTime() - minutesAway * 60_000;
        if (Math.abs(expectedFireTime - scheduledFireTime) > 60_000) {
          this.logger.debug(
            `[REMINDER] Occurrence ${occurrenceId} time changed (expected=${new Date(expectedFireTime).toISOString()}, scheduled=${new Date(scheduledFireTime).toISOString()}). Ignoring stale job.`,
          );
          continue;
        }

        this.logger.log(
          `[REMINDER] Emitting service-request.reminder for ${occurrenceId}, clinicId=${req.clinicId}, branchId=${req.branchId}, roles=${(req.systemRoles || []).join(',')}, customRoleIds=${(req.customRoleIds || []).join(',')}`,
        );

        this.eventEmitter.emit('service-request.reminder', {
          eventName:
            minutesAway <= 5
              ? 'service_request.urgent_reminder'
              : 'service_request.reminder',
          requestId: req.id,
          occurrenceId: occ.id,
          patientId: req.patientId,
          clinicId: req.clinicId,
          branchId: req.branchId,
          assigneeId: req.assigneeId,
          systemRoles: req.systemRoles || [],
          customRoleIds: req.customRoleIds || [],
          type: req.type,
          title: req.title || `${req.type} Task`,
          scheduledAt: occ.scheduledAt,
          occurrenceIndex: occ.occurrenceIndex,
          minutesAway,
          priority: minutesAway <= 5 ? 'URGENT' : 'HIGH',
          patientName: req.patient
            ? `${req.patient.firstName} ${req.patient.lastName}`
            : 'Unknown Patient',
        });

        occ.reminderSent = true;
        await this.occurrenceRepo.save(occ);

        this.logger.log(
          `[REMINDER] Successfully sent reminder for occurrence ${occurrenceId}`,
        );
      } catch (err) {
        this.logger.error(
          `[REMINDER] Failed to process: ${err.message}`,
          err.stack,
        );
        throw err;
      }
    }
  }

  private async handleEscalationJob(
    jobs: Job<ServiceRequestEscalationJobData>[],
  ) {
    for (const job of jobs) {
      try {
        const { occurrenceId, scheduledFireTime } = job.data;
        this.logger.log(
          `[ESCALATION] Processing job ${job.id} for occurrence ${occurrenceId}`,
        );

        const occ = await this.occurrenceRepo.findOne({
          where: { id: occurrenceId },
          relations: ['serviceRequest', 'serviceRequest.patient'],
        });

        if (!occ) {
          this.logger.warn(
            `[ESCALATION] Occurrence ${occurrenceId} not found, skipping.`,
          );
          continue;
        }

        // ONLY escalate if it's still PENDING
        if (occ.status !== occurrence_status.PENDING) {
          this.logger.debug(
            `[ESCALATION] Occurrence ${occurrenceId} status=${occ.status}, not PENDING. Skipping.`,
          );
          continue;
        }

        // Check if scheduledAt actually matches what we expect
        // The escalation job is scheduled to fire at the exact scheduledAt time.
        const expectedFireTime = occ.scheduledAt.getTime();
        this.logger.debug(
          `[ESCALATION] Occurrence ${occurrenceId}: expectedFireTime=${new Date(expectedFireTime).toISOString()}, scheduledFireTime=${new Date(scheduledFireTime).toISOString()}, diff=${Math.abs(expectedFireTime - scheduledFireTime)}ms`,
        );
        if (Math.abs(expectedFireTime - scheduledFireTime) > 60_000) {
          this.logger.debug(
            `[ESCALATION] Occurrence ${occurrenceId} time changed. Ignoring stale escalation job.`,
          );
          continue;
        }

        // Mark as OVERDUE
        occ.status = occurrence_status.OVERDUE;
        await this.occurrenceRepo.save(occ);

        const req = occ.serviceRequest;

        this.logger.log(
          `[ESCALATION] Emitting service-request.escalated for ${occurrenceId}, clinicId=${req.clinicId}, branchId=${req.branchId}, roles=${(req.systemRoles || []).join(',')}, customRoleIds=${(req.customRoleIds || []).join(',')}`,
        );

        this.eventEmitter.emit('service-request.escalated', {
          eventName: 'service_request.overdue',
          requestId: req.id,
          occurrenceId: occ.id,
          assigneeId: req.assigneeId,
          patientId: req.patientId,
          clinicId: req.clinicId,
          branchId: req.branchId,
          systemRoles: req.systemRoles || [],
          customRoleIds: req.customRoleIds || [],
          type: req.type,
          title: `OVERDUE: ${req.title || req.type}`,
          scheduledAt: occ.scheduledAt,
          priority: req.priority,
          patientName: req.patient
            ? `${req.patient.firstName} ${req.patient.lastName}`
            : 'Unknown Patient',
        });

        this.logger.log(
          `[ESCALATION] Successfully escalated occurrence ${occurrenceId}`,
        );
      } catch (err) {
        this.logger.error(
          `[ESCALATION] Failed to process: ${err.message}`,
          err.stack,
        );
        throw err;
      }
    }
  }

  private async handleMedicationDoseJob(jobs: Job<{ scheduleId: string }>[]) {
    for (const job of jobs) {
      try {
        const { scheduleId } = job.data;

        // We need ServiceRequestService to create the request, but we are inside the worker
        // To avoid circular dependency if ServiceRequestWorker is in the same module, we can inject ServiceRequestService?
        // Yes, ServiceRequestService is in the same module. But wait, ServiceRequestWorker doesn't have ServiceRequestService injected yet.
        // I'll emit an event and let a listener handle it, OR I can inject ServiceRequestService.
        // Since it's a small codebase, I will emit an internal event that ServiceRequestService or another listener can catch,
        // or I can just inject the scheduleRepo here. But creating a ServiceRequest requires `this.srService.createRequest`.
        // Let's emit an event `medication_dose.process` and handle it in ServiceRequestService.
        this.eventEmitter.emit('medication_dose.process_job', { scheduleId });
      } catch (err) {
        this.logger.error(
          `Failed to process medication dose job: ${err.message}`,
          err.stack,
        );
        throw err;
      }
    }
  }
}
