import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual, In, DataSource, Between } from 'typeorm';
import { ServiceRequestEntity } from './entity/service_request.entity';
import { ServiceRequestOccurrenceEntity } from './entity/service_request_occurrence.entity';
import { MedicationScheduleEntity } from './entity/medication_schedule.entity';
import { DoseHistoryEntity } from './entity/dose_history.entity';
import {
  service_request_status,
  occurrence_status,
} from 'src/common/enum/all.enum';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';
import { OnEvent, EventEmitter2 } from '@nestjs/event-emitter';

@Injectable()
export class ServiceRequestService {
  private readonly logger = new Logger(ServiceRequestService.name);

  constructor(
    @InjectRepository(ServiceRequestEntity)
    private readonly requestRepo: Repository<ServiceRequestEntity>,
    @InjectRepository(ServiceRequestOccurrenceEntity)
    private readonly occurrenceRepo: Repository<ServiceRequestOccurrenceEntity>,
    @InjectRepository(MedicationScheduleEntity)
    private readonly scheduleRepo: Repository<MedicationScheduleEntity>,
    @InjectRepository(DoseHistoryEntity)
    private readonly doseRepo: Repository<DoseHistoryEntity>,
    private readonly dataSource: DataSource,
    @InjectPgBoss() private readonly boss: PgBoss,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  // ─── Service Requests ────────────────────────────────────

  async createRequest(data: any): Promise<ServiceRequestEntity> {
    const isRecurring =
      data.isRecurring === true || data.isRecurring === 'true';
    const occurrences = parseInt(data.occurrences) || 1;
    const intervalHours = parseFloat(data.intervalHours) || 0;
    const reminderMinutesBefore =
      data.reminderMinutesBefore !== undefined
        ? parseInt(data.reminderMinutesBefore)
        : 10;

    const newRequest = this.requestRepo.create({
      ...data,
      isRecurring,
      intervalHours: isRecurring ? intervalHours : null,
      totalOccurrences: occurrences,
      reminderMinutesBefore,
      systemRoles: data.systemRoles || data.notifiedRoles || [],
      customRoleIds: data.customRoleIds || [],
      protocolData: data.protocolData || null,
      checklist: [], // Deprecated — occurrences go to separate table
    } as any);
    const saved = await this.requestRepo.save(newRequest as any);

    // Generate occurrence rows
    const startTime = data.scheduledTime
      ? new Date(data.scheduledTime).getTime()
      : Date.now();

    const occurrenceEntities: Partial<ServiceRequestOccurrenceEntity>[] = [];
    if (isRecurring && occurrences > 0 && intervalHours > 0) {
      for (let i = 0; i < occurrences; i++) {
        occurrenceEntities.push({
          serviceRequestId: saved.id,
          occurrenceIndex: i,
          scheduledAt: new Date(startTime + i * intervalHours * 60 * 60 * 1000),
          status: occurrence_status.PENDING,
          reminderSent: false,
        });
      }
    } else {
      occurrenceEntities.push({
        serviceRequestId: saved.id,
        occurrenceIndex: 0,
        scheduledAt: new Date(startTime),
        status: occurrence_status.PENDING,
        reminderSent: false,
      });
    }

    const savedOccurrences = await this.occurrenceRepo.save(
      occurrenceEntities.map((o) => this.occurrenceRepo.create(o)),
    );

    // Schedule Jobs
    for (const occ of savedOccurrences) {
      const reminderFireTime =
        occ.scheduledAt.getTime() - reminderMinutesBefore * 60_000;
      const escalationFireTime = occ.scheduledAt.getTime(); // Escalate at the exact time
      const now = Date.now();

      this.logger.log(
        `[SR-SCHEDULE] Occurrence ${occ.id}: scheduledAt=${occ.scheduledAt.toISOString()}, ` +
          `reminderFireTime=${new Date(reminderFireTime).toISOString()} (${reminderMinutesBefore}m before), ` +
          `escalationFireTime=${new Date(escalationFireTime).toISOString()}, now=${new Date(now).toISOString()}`,
      );

      if (reminderFireTime > now) {
        await this.boss.send(
          'service-request-reminder',
          {
            occurrenceId: occ.id,
            minutesAway: reminderMinutesBefore,
            scheduledFireTime: reminderFireTime,
          },
          {
            startAfter: new Date(reminderFireTime),
            singletonKey: `sr-reminder:${occ.id}`,
          },
        );
        this.logger.log(
          `[SR-SCHEDULE] Reminder job CREATED for occ ${occ.id}, fires at ${new Date(reminderFireTime).toISOString()}`,
        );
      } else {
        this.logger.warn(
          `[SR-SCHEDULE] Reminder job SKIPPED for occ ${occ.id} — fire time is in the past`,
        );
      }

      if (escalationFireTime > now) {
        await this.boss.send(
          'service-request-escalation',
          {
            occurrenceId: occ.id,
            scheduledFireTime: escalationFireTime,
          },
          {
            startAfter: new Date(escalationFireTime),
            singletonKey: `sr-escalation:${occ.id}`,
          },
        );
        this.logger.log(
          `[SR-SCHEDULE] Escalation job CREATED for occ ${occ.id}, fires at ${new Date(escalationFireTime).toISOString()}`,
        );
      } else {
        this.logger.warn(
          `[SR-SCHEDULE] Escalation job SKIPPED for occ ${occ.id} — fire time is in the past`,
        );
      }
    }

    // Return with occurrences loaded
    const created = await this.findRequestById(saved.id);
    this.emitTaskEvent('created', created);
    return created;
  }

  /** Live bed board (inpatient SSE): a bed's task was created / completed / is due. */
  private emitTaskEvent(kind: 'created' | 'completed', req: ServiceRequestEntity | null) {
    if (!req?.clinicId || !(req as any).bedId) return;
    this.eventEmitter.emit(`inpatient.task.${kind}`, {
      eventName: `inpatient.task.${kind}`,
      clinicId: req.clinicId,
      branchId: req.branchId ?? null,
      bedId: (req as any).bedId,
      taskId: req.id,
      title: req.title ?? null,
      priority: req.priority,
    });
  }

  async findRequestById(id: string): Promise<ServiceRequestEntity> {
    const req = await this.requestRepo.findOne({
      where: { id },
      relations: [
        'requester',
        'assignee',
        'patient',
        'occurrences',
        'occurrences.completedBy',
      ],
      order: { occurrences: { scheduledAt: 'ASC' } },
    });
    if (!req) throw new NotFoundException(`Service request ${id} not found`);
    return req;
  }

  async getRequestsByClinic(
    clinicId: string,
    status?: service_request_status,
    branchId?: string,
  ): Promise<ServiceRequestEntity[]> {
    const where: any = { clinicId };
    if (status) where.status = status;
    if (branchId) where.branchId = branchId;

    return this.requestRepo.find({
      where,
      relations: ['assignee', 'patient', 'occurrences', 'bed', 'bed.room'],
      order: { createdAt: 'DESC' },
    });
  }

  async getRequestsByAssignee(
    assigneeId: string,
    status?: service_request_status,
  ): Promise<ServiceRequestEntity[]> {
    const where: any = { assigneeId };
    if (status) where.status = status;
    return this.requestRepo.find({
      where,
      relations: ['patient', 'occurrences'],
      order: { scheduledTime: 'ASC' },
    });
  }

  async getRequestsByPatient(
    patientId: string,
    branchId?: string,
  ): Promise<ServiceRequestEntity[]> {
    const where: any = { patientId };
    if (branchId) where.branchId = branchId;

    return this.requestRepo.find({
      where,
      relations: [
        'assignee',
        'requester',
        'bed',
        'bed.room',
        'occurrences',
        'occurrences.completedBy',
      ],
      order: { createdAt: 'DESC', occurrences: { scheduledAt: 'ASC' } },
    });
  }

  async getRequestsByBedAssignment(
    bedAssignmentId: string,
  ): Promise<ServiceRequestEntity[]> {
    return this.requestRepo.find({
      where: { bedAssignmentId },
      relations: ['assignee', 'occurrences', 'occurrences.completedBy'],
      order: { createdAt: 'DESC' },
    });
  }

  async updateRequestStatus(
    id: string,
    status: service_request_status,
    completedById?: string,
  ): Promise<ServiceRequestEntity> {
    const req = await this.findRequestById(id);
    req.status = status;
    if (status === service_request_status.COMPLETED) {
      req.completedAt = new Date();
      req.completedById = completedById || null;
    }
    return this.requestRepo.save(req);
  }

  /**
   * Race-safe occurrence completion with pessimistic lock on parent task.
   */
  async completeOccurrence(
    taskId: string,
    occurrenceId: string,
    completedById: string,
  ): Promise<ServiceRequestEntity> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      // 1. Lock parent task row (SELECT ... FOR UPDATE)
      const task = await qr.manager
        .createQueryBuilder(ServiceRequestEntity, 'sr')
        .setLock('pessimistic_write')
        .where('sr.id = :taskId', { taskId })
        .getOne();
      if (!task) throw new NotFoundException('Task not found');

      // 2. Complete the occurrence
      await qr.manager.update(ServiceRequestOccurrenceEntity, occurrenceId, {
        status: occurrence_status.COMPLETED,
        completedAt: new Date(),
        completedById,
      });

      // 3. Re-count remaining inside the lock
      const remaining = await qr.manager.count(ServiceRequestOccurrenceEntity, {
        where: {
          serviceRequestId: taskId,
          status: In([occurrence_status.PENDING, occurrence_status.OVERDUE]),
        },
      });

      // 4. Transition parent
      if (remaining === 0) {
        task.status = service_request_status.COMPLETED;
        task.completedAt = new Date();
        task.completedById = completedById;
      } else {
        task.status = service_request_status.IN_PROGRESS;
      }
      await qr.manager.save(ServiceRequestEntity, task);
      await qr.commitTransaction();

      const done = await this.findRequestById(taskId);
      this.emitTaskEvent('completed', done);
      return done;
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }

  /**
   * Skip an occurrence (patient refused, contraindication, etc.)
   * Same pessimistic-lock pattern as completeOccurrence.
   */
  async skipOccurrence(
    taskId: string,
    occurrenceId: string,
    skippedById: string,
    reason?: string,
  ): Promise<ServiceRequestEntity> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const task = await qr.manager
        .createQueryBuilder(ServiceRequestEntity, 'sr')
        .setLock('pessimistic_write')
        .where('sr.id = :taskId', { taskId })
        .getOne();
      if (!task) throw new NotFoundException('Task not found');

      await qr.manager.update(ServiceRequestOccurrenceEntity, occurrenceId, {
        status: occurrence_status.SKIPPED,
        completedAt: new Date(),
        completedById: skippedById,
        skipReason: reason || null,
      });

      // SKIPPED counts as "resolved"
      const remaining = await qr.manager.count(ServiceRequestOccurrenceEntity, {
        where: {
          serviceRequestId: taskId,
          status: In([occurrence_status.PENDING, occurrence_status.OVERDUE]),
        },
      });

      if (remaining === 0) {
        task.status = service_request_status.COMPLETED;
        task.completedAt = new Date();
      } else {
        task.status = service_request_status.IN_PROGRESS;
      }
      await qr.manager.save(ServiceRequestEntity, task);
      await qr.commitTransaction();

      return this.findRequestById(taskId);
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }

  /**
   * Cancel a task mid-protocol. Sets all remaining PENDING/OVERDUE occurrences to CANCELLED.
   */
  async cancelTask(taskId: string): Promise<ServiceRequestEntity> {
    await this.occurrenceRepo.update(
      {
        serviceRequestId: taskId,
        status: In([occurrence_status.PENDING, occurrence_status.OVERDUE]),
      },
      { status: occurrence_status.CANCELLED },
    );
    await this.requestRepo.update(taskId, {
      status: service_request_status.CANCELLED,
      isInterrupted: true,
    });
    return this.findRequestById(taskId);
  }

  /** @deprecated Use completeOccurrence instead */
  async completeChecklistItem(
    id: string,
    index: number,
    completedById: string,
  ): Promise<ServiceRequestEntity> {
    const req = await this.findRequestById(id);
    if (!req.checklist || !Array.isArray(req.checklist)) {
      throw new NotFoundException(`No checklist found for task ${id}`);
    }

    const item = req.checklist.find((i) => i.occurrenceIndex === index);
    if (!item) {
      throw new NotFoundException(`Checklist item index ${index} not found`);
    }

    item.completed = true;
    item.completedAt = new Date();
    item.completedById = completedById;

    // Check if all items are completed
    const allCompleted = req.checklist.every((i) => i.completed);
    if (allCompleted) {
      req.status = service_request_status.COMPLETED;
      req.completedAt = new Date();
      req.completedById = completedById;
    } else {
      req.status = service_request_status.IN_PROGRESS;
    }

    return this.requestRepo.save(req);
  }

  async escalateRequest(
    id: string,
    escalatedToId: string,
  ): Promise<ServiceRequestEntity> {
    const req = await this.findRequestById(id);
    req.isEscalated = true;
    req.escalatedToId = escalatedToId;
    req.escalatedAt = new Date();
    req.status = service_request_status.ESCALATED;
    return this.requestRepo.save(req);
  }

  /** Find overdue requests — used by pg-boss alert job */
  async getOverdueRequests(): Promise<ServiceRequestEntity[]> {
    return this.requestRepo.find({
      where: {
        status: In([
          service_request_status.PENDING,
          service_request_status.ASSIGNED,
        ]),
        scheduledTime: LessThanOrEqual(new Date()),
        isEscalated: false,
      },
      relations: ['assignee', 'patient'],
    });
  }

  /** Find upcoming requests (within N minutes) for sending alerts */
  async getUpcomingRequests(
    withinMinutes: number,
  ): Promise<ServiceRequestEntity[]> {
    const now = new Date();
    const threshold = new Date(now.getTime() + withinMinutes * 60 * 1000);

    return this.requestRepo
      .createQueryBuilder('req')
      .where('req.status IN (:...statuses)', {
        statuses: [
          service_request_status.PENDING,
          service_request_status.ASSIGNED,
        ],
      })
      .andWhere('req.scheduled_time <= :threshold', { threshold })
      .andWhere('req.scheduled_time > :now', { now })
      .andWhere('req.alert_sent = false')
      .getMany();
  }

  async markAlertSent(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.requestRepo.update(ids, { alertSent: true });
  }

  // ─── Medication Schedule ─────────────────────────────────

  async createSchedule(
    data: Partial<MedicationScheduleEntity>,
  ): Promise<MedicationScheduleEntity> {
    const schedule = this.scheduleRepo.create({
      ...data,
      nextDoseAt: data.startDate || new Date(),
    });
    const saved = await this.scheduleRepo.save(schedule);

    if (saved.nextDoseAt) {
      const fireTime = saved.nextDoseAt.getTime();
      await this.boss.send(
        'medication-dose-alert',
        { scheduleId: saved.id },
        {
          startAfter: new Date(fireTime),
          singletonKey: `medication-dose:${saved.id}:${fireTime}`,
        },
      );
    }

    return saved;
  }

  async getSchedulesForPatient(
    patientId: string,
    activeOnly = true,
  ): Promise<MedicationScheduleEntity[]> {
    const where: any = { patientId };
    if (activeOnly) where.isActive = true;
    return this.scheduleRepo.find({ where, order: { nextDoseAt: 'ASC' } });
  }

  async getSchedulesForClinic(
    clinicId: string,
  ): Promise<MedicationScheduleEntity[]> {
    return this.scheduleRepo.find({
      where: { clinicId, isActive: true },
      order: { nextDoseAt: 'ASC' },
    });
  }

  async deactivateSchedule(id: string): Promise<void> {
    await this.scheduleRepo.update(id, { isActive: false });
  }

  /** Called after a dose is given: advance nextDoseAt, increment dosesGiven */
  async advanceSchedule(scheduleId: string): Promise<MedicationScheduleEntity> {
    const schedule = await this.scheduleRepo.findOne({
      where: { id: scheduleId },
    });
    if (!schedule)
      throw new NotFoundException(`Schedule ${scheduleId} not found`);

    schedule.dosesGiven += 1;

    // Check if schedule is complete
    if (schedule.totalDoses && schedule.dosesGiven >= schedule.totalDoses) {
      schedule.isActive = false;
      schedule.nextDoseAt = null;
    } else if (schedule.endDate && new Date() >= schedule.endDate) {
      schedule.isActive = false;
      schedule.nextDoseAt = null;
    } else {
      schedule.nextDoseAt = new Date(
        Date.now() + schedule.intervalMinutes * 60 * 1000,
      );
    }

    const saved = await this.scheduleRepo.save(schedule);

    if (saved.isActive && saved.nextDoseAt) {
      const fireTime = saved.nextDoseAt.getTime();
      await this.boss.send(
        'medication-dose-alert',
        { scheduleId: saved.id },
        {
          startAfter: new Date(fireTime),
          singletonKey: `medication-dose:${saved.id}:${fireTime}`,
        },
      );
    }

    return saved;
  }

  /** Find active medication schedules that are due now or overdue */
  async getDueSchedules(): Promise<MedicationScheduleEntity[]> {
    return this.scheduleRepo.find({
      where: {
        isActive: true,
        nextDoseAt: LessThanOrEqual(new Date()),
      },
      order: { nextDoseAt: 'ASC' },
    });
  }

  // ─── Dose History ────────────────────────────────────────

  async recordDose(
    data: Partial<DoseHistoryEntity>,
  ): Promise<DoseHistoryEntity> {
    const dose = this.doseRepo.create(data);
    const saved = await this.doseRepo.save(dose);

    // Advance the schedule
    if (data.scheduleId) {
      await this.advanceSchedule(data.scheduleId);
    }

    // Complete the linked service request
    if (data.serviceRequestId) {
      await this.updateRequestStatus(
        data.serviceRequestId,
        service_request_status.COMPLETED,
        data.administeredById,
      );
    }

    return saved;
  }

  async getDoseHistory(
    patientId: string,
    scheduleId?: string,
  ): Promise<DoseHistoryEntity[]> {
    const where: any = { patientId };
    if (scheduleId) where.scheduleId = scheduleId;
    return this.doseRepo.find({ where, order: { administeredAt: 'DESC' } });
  }

  @OnEvent('medication_dose.process_job')
  async handleMedicationDoseProcess(payload: { scheduleId: string }) {
    const schedule = await this.scheduleRepo.findOne({
      where: { id: payload.scheduleId },
    });
    if (!schedule || !schedule.isActive || !schedule.nextDoseAt) return;

    // Double-check that it is due
    if (schedule.nextDoseAt.getTime() > Date.now()) return;

    // Auto-create a service request for this dose
    await this.createRequest({
      requesterId: schedule.orderedById,
      patientId: schedule.patientId,
      clinicId: schedule.clinicId,
      bedAssignmentId: schedule.bedAssignmentId,
      type: 'MEDICATION' as any,
      priority: 'MEDIUM' as any,
      status: 'PENDING' as any,
      title: `Administer ${schedule.medicationName} (${schedule.dosage || ''})`,
      description: `Route: ${schedule.route || 'N/A'} | Dose ${schedule.dosesGiven + 1}${schedule.totalDoses ? '/' + schedule.totalDoses : ''}`,
      scheduledTime: schedule.nextDoseAt,
    });

    // Emit alert (NotificationListener will catch this and dispatch)
    this.eventEmitter.emit('service-request.alert', {
      eventName: 'medication_dose.due',
      patientId: schedule.patientId,
      clinicId: schedule.clinicId,
      medicationName: schedule.medicationName,
      dosage: schedule.dosage,
      nextDoseAt: schedule.nextDoseAt,
    });
  }
}
