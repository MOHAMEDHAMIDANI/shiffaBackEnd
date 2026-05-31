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
    await this.boss.work<ServiceRequestReminderJobData>(
      'service-request-reminder',
      this.handleReminderJob.bind(this),
    );

    await this.boss.work<ServiceRequestEscalationJobData>(
      'service-request-escalation',
      this.handleEscalationJob.bind(this),
    );

    await this.boss.work<{ scheduleId: string }>(
      'medication-dose-alert',
      this.handleMedicationDoseJob.bind(this),
    );

    this.logger.log('ServiceRequestWorker initialized for reminders, escalations, and medication doses');
  }

  private async handleReminderJob(job: Job<ServiceRequestReminderJobData>) {
    try {
      const { occurrenceId, minutesAway, scheduledFireTime } = job.data;
      
      const ageMs = Date.now() - scheduledFireTime;
      if (ageMs > 10 * 60 * 1000) {
        this.logger.warn(`Stale service request reminder job ${job.id} for ${occurrenceId}, skipping.`);
        return;
      }

      const occ = await this.occurrenceRepo.findOne({
        where: { id: occurrenceId },
        relations: ['serviceRequest', 'serviceRequest.patient'],
      });

      if (!occ || occ.status !== occurrence_status.PENDING) {
        return;
      }

      if (occ.reminderSent) {
        return;
      }

      const req = occ.serviceRequest;
      if (!req) return;

      // Ensure the scheduledAt time still aligns (in case it was updated without proper job cancelling)
      const expectedFireTime = occ.scheduledAt.getTime() - (minutesAway * 60_000);
      if (Math.abs(expectedFireTime - scheduledFireTime) > 60_000) {
         this.logger.debug(`Service request occurrence ${occurrenceId} time changed. Ignoring stale reminder job.`);
         return;
      }

      this.eventEmitter.emit('service-request.reminder', {
        eventName: minutesAway <= 5 ? 'service_request.urgent_reminder' : 'service_request.reminder',
        requestId: req.id,
        occurrenceId: occ.id,
        patientId: req.patientId,
        clinicId: req.clinicId,
        assigneeId: req.assigneeId,
        systemRoles: req.systemRoles || [],
        customRoleIds: req.customRoleIds || [],
        type: req.type,
        title: req.title || `${req.type} Task`,
        scheduledAt: occ.scheduledAt,
        occurrenceIndex: occ.occurrenceIndex,
        minutesAway,
        priority: minutesAway <= 5 ? 'URGENT' : 'HIGH',
        patientName: req.patient ? `${req.patient.firstName} ${req.patient.lastName}` : 'Unknown Patient',
      });

      occ.reminderSent = true;
      await this.occurrenceRepo.save(occ);

      this.logger.log(`Sent reminder for service request occurrence ${occurrenceId}`);
    } catch (err) {
      this.logger.error(`Failed to process service request reminder: ${err.message}`, err.stack);
      throw err;
    }
  }

  private async handleEscalationJob(job: Job<ServiceRequestEscalationJobData>) {
    try {
      const { occurrenceId, scheduledFireTime } = job.data;
      
      const occ = await this.occurrenceRepo.findOne({
        where: { id: occurrenceId },
        relations: ['serviceRequest', 'serviceRequest.patient'],
      });

      // ONLY escalate if it's still PENDING
      if (!occ || occ.status !== occurrence_status.PENDING) {
        return;
      }

      // Check if scheduledAt actually matches what we expect
      // The escalation job is scheduled for scheduledAt + 5 mins.
      const expectedFireTime = occ.scheduledAt.getTime() + (5 * 60_000);
      if (Math.abs(expectedFireTime - scheduledFireTime) > 60_000) {
         this.logger.debug(`Service request occurrence ${occurrenceId} time changed. Ignoring stale escalation job.`);
         return;
      }

      // Mark as OVERDUE
      occ.status = occurrence_status.OVERDUE;
      await this.occurrenceRepo.save(occ);

      const req = occ.serviceRequest;

      this.eventEmitter.emit('service-request.escalated', {
        eventName: 'service_request.overdue',
        requestId: req.id,
        occurrenceId: occ.id,
        assigneeId: req.assigneeId,
        patientId: req.patientId,
        clinicId: req.clinicId,
        type: req.type,
        title: `OVERDUE: ${req.title || req.type}`,
        scheduledAt: occ.scheduledAt,
        priority: req.priority,
      });

      this.logger.log(`Escalated service request occurrence ${occurrenceId}`);
    } catch (err) {
      this.logger.error(`Failed to process service request escalation: ${err.message}`, err.stack);
      throw err;
    }
  }

  private async handleMedicationDoseJob(job: Job<{ scheduleId: string }>) {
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
      this.logger.error(`Failed to process medication dose job: ${err.message}`, err.stack);
      throw err;
    }
  }
}
