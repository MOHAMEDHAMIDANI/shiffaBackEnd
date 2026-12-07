import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, In, LessThanOrEqual, MoreThanOrEqual, Raw } from 'typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { InAppChannel } from 'src/notification/channels/in-app.channel';
import { notification_category } from 'src/common/enum/all.enum';
import {
  MedicationReminderEntity,
  MedicationSource,
} from './entity/medication-reminder.entity';
import {
  MedicationLogEntity,
  DoseStatus,
} from './entity/medication-log.entity';
import { CreateMedicationReminderDto } from './dto/create-medication-reminder.dto';
import { UpdateMedicationReminderDto } from './dto/update-medication-reminder.dto';
import { LogDoseDto } from './dto/log-dose.dto';

@Injectable()
export class MedicationReminderService {
  private readonly logger = new Logger(MedicationReminderService.name);

  constructor(
    @InjectRepository(MedicationReminderEntity)
    private readonly reminderRepo: Repository<MedicationReminderEntity>,
    @InjectRepository(MedicationLogEntity)
    private readonly logRepo: Repository<MedicationLogEntity>,
    private readonly inAppChannel: InAppChannel,
  ) {}

  // ─── Reminder Management (CRUD) ──────────────────────────────────────────────

  /**
   * Every method takes the caller's userId and, when acting for a family
   * member (authorised by ActingPatientGuard), that member's patientId.
   * Reminders of a member are keyed by patient_id; a member without an
   * account gets the caller as notification recipient (userId).
   */
  private ownerWhere(userId: string, patientId?: string): any {
    if (patientId) return { patientId };
    // Own reminders only: a dependent's reminders also carry the guardian's userId
    // (notification recipient) but belong to the dependent's patient record.
    return {
      userId,
      patientId: Raw(
        (a) => `(${a} IS NULL OR ${a} IN (SELECT p.id FROM patient p WHERE p.user_id = :ownerUid))`,
        { ownerUid: userId },
      ),
    };
  }

  async create(
    userId: string,
    dto: CreateMedicationReminderDto,
    patientId?: string,
  ): Promise<MedicationReminderEntity> {
    let recipientUserId = userId;
    let ownerPatientId = patientId ?? null;
    if (patientId) {
      const [member] = await this.reminderRepo.query(`SELECT user_id FROM patient WHERE id = $1`, [patientId]);
      recipientUserId = member?.user_id ?? userId;
    } else {
      const [own] = await this.reminderRepo.query(`SELECT id FROM patient WHERE user_id = $1 LIMIT 1`, [userId]);
      ownerPatientId = own?.id ?? null;
    }
    const reminder = this.reminderRepo.create({
      ...dto,
      userId: recipientUserId,
      patientId: ownerPatientId,
      source: MedicationSource.SELF,
    });
    return this.reminderRepo.save(reminder);
  }

  async findAll(userId: string, patientId?: string): Promise<MedicationReminderEntity[]> {
    return this.reminderRepo.find({
      where: this.ownerWhere(userId, patientId),
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(userId: string, id: string, patientId?: string): Promise<MedicationReminderEntity> {
    const reminder = await this.reminderRepo.findOne({ where: { id, ...this.ownerWhere(userId, patientId) } });
    if (!reminder) {
      throw new NotFoundException(`Medication reminder not found.`);
    }
    return reminder;
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateMedicationReminderDto,
    patientId?: string,
  ): Promise<MedicationReminderEntity> {
    const reminder = await this.findOne(userId, id, patientId);
    Object.assign(reminder, dto);
    // A reminder created from a prescription is "reviewed" once the patient saves it
    reminder.needsReview = false;
    return this.reminderRepo.save(reminder);
  }

  async remove(userId: string, id: string, patientId?: string): Promise<void> {
    const reminder = await this.findOne(userId, id, patientId);
    await this.reminderRepo.remove(reminder);
  }

  // ─── Daily Dose Tracker & Logs ────────────────────────────────────────────────

  /**
   * Returns scheduled doses for a given target date (YYYY-MM-DD or today),
   * enriched with their recorded log status (PENDING, TAKEN, SKIPPED, MISSED).
   */
  async getTodayDoses(userId: string, dateStr?: string, patientId?: string) {
    const targetDate = dateStr ? new Date(dateStr) : new Date();
    // Use local date components to avoid UTC-shift issues
    const year = targetDate.getFullYear();
    const month = String(targetDate.getMonth() + 1).padStart(2, '0');
    const day = String(targetDate.getDate()).padStart(2, '0');
    const dateFormatted = `${year}-${month}-${day}`; // "YYYY-MM-DD" in LOCAL time
    const dayOfWeek = (targetDate.getDay() === 0 ? 7 : targetDate.getDay()).toString(); // 1=Mon...7=Sun

    // 1. Fetch active reminders active on targetDate
    const reminders = await this.reminderRepo
      .createQueryBuilder('r')
      .where(
        patientId
          ? 'r.patientId = :owner'
          : 'r.userId = :owner AND (r.patientId IS NULL OR r.patientId IN (SELECT p.id FROM patient p WHERE p.user_id = :owner))',
        { owner: patientId ?? userId },
      )
      .andWhere('r.isActive = true')
      .andWhere('r.startDate <= :targetDate', { targetDate: dateFormatted })
      .andWhere('(r.endDate IS NULL OR r.endDate >= :targetDate)', { targetDate: dateFormatted })
      .getMany();

    // 2. Fetch existing logs for today (full local day range)
    const startOfDay = new Date(year, targetDate.getMonth(), targetDate.getDate(), 0, 0, 0, 0);
    const endOfDay = new Date(year, targetDate.getMonth(), targetDate.getDate(), 23, 59, 59, 999);

    const logs = patientId
      ? reminders.length
        ? await this.logRepo.find({
            where: {
              reminderId: In(reminders.map((r) => r.id)),
              scheduledFor: Between(startOfDay, endOfDay),
            },
          })
        : []
      : await this.logRepo.find({
          where: {
            userId,
            scheduledFor: Between(startOfDay, endOfDay),
          },
        });

    // Build a map keyed by reminderId + "HH:MM" for fast lookup
    const logMap = new Map<string, MedicationLogEntity>();
    for (const log of logs) {
      const logTime = new Date(log.scheduledFor);
      const hh = String(logTime.getHours()).padStart(2, '0');
      const mm = String(logTime.getMinutes()).padStart(2, '0');
      const key = `${log.reminderId}_${hh}:${mm}`;
      logMap.set(key, log);
    }

    // 3. Assemble today's scheduled doses
    const doses: Array<{
      reminder: MedicationReminderEntity;
      scheduledFor: string;
      status: DoseStatus;
      logId?: string;
      takenAt?: Date;
      notes?: string;
    }> = [];

    for (const reminder of reminders) {
      // Check daysOfWeek filter
      if (
        reminder.daysOfWeek &&
        reminder.daysOfWeek.length > 0 &&
        !reminder.daysOfWeek.includes(dayOfWeek)
      ) {
        continue;
      }

      for (const time of reminder.scheduleTimes) {
        // Build scheduledFor as LOCAL time (no 'Z' suffix = no UTC shift)
        const [h, m] = time.split(':').map(Number);
        const scheduledLocal = new Date(year, targetDate.getMonth(), targetDate.getDate(), h, m, 0, 0);
        const key = `${reminder.id}_${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        const existingLog = logMap.get(key);

        doses.push({
          reminder,
          scheduledFor: scheduledLocal.toISOString(),
          status: existingLog ? existingLog.status : DoseStatus.PENDING,
          logId: existingLog ? existingLog.id : undefined,
          takenAt: existingLog?.takenAt,
          notes: existingLog?.notes,
        });
      }
    }

    // Sort doses chronologically
    doses.sort(
      (a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime(),
    );

    const takenCount = doses.filter((d) => d.status === DoseStatus.TAKEN).length;
    const totalCount = doses.length;

    return {
      date: dateFormatted,
      totalCount,
      takenCount,
      adherenceRate: totalCount > 0 ? Math.round((takenCount / totalCount) * 100) : 100,
      doses,
    };
  }

  /**
   * Log or update a dose status (TAKEN, SKIPPED, MISSED).
   */
  async logDose(userId: string, dto: LogDoseDto, patientId?: string): Promise<MedicationLogEntity> {
    const reminder = await this.findOne(userId, dto.reminderId, patientId);
    // Logs belong to the reminder's recipient (the caller when acting for self).
    if (patientId) userId = reminder.userId;

    const scheduledDate = new Date(dto.scheduledFor);

    let log = await this.logRepo.findOne({
      where: {
        reminderId: reminder.id,
        userId,
        scheduledFor: scheduledDate,
      },
    });

    if (!log) {
      log = this.logRepo.create({
        reminderId: reminder.id,
        userId,
        scheduledFor: scheduledDate,
      });
    }

    log.status = dto.status;
    log.notes = dto.notes || log.notes;

    if (dto.status === DoseStatus.TAKEN) {
      log.takenAt = dto.takenAt ? new Date(dto.takenAt) : new Date();
    } else {
      log.takenAt = null;
    }

    return this.logRepo.save(log);
  }

  /**
   * Calculate adherence statistics over the past N days.
   */
  async getAdherenceStats(userId: string, days = 7, patientId?: string) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);

    // Logs of this person's reminders only (a dependent's doses are logged under the guardian).
    const ids = (await this.reminderRepo.find({ where: this.ownerWhere(userId, patientId), select: ['id'] })).map((r) => r.id);
    const logs: MedicationLogEntity[] = ids.length
      ? await this.logRepo.find({ where: { reminderId: In(ids), scheduledFor: Between(start, end) } })
      : [];

    // PENDING rows are placeholders created when a reminder notification is sent;
    // only doses the user acted on (or that were marked missed) count.
    const actedLogs = logs.filter((l) => l.status !== DoseStatus.PENDING);
    const totalLogged = actedLogs.length;
    const taken = actedLogs.filter((l) => l.status === DoseStatus.TAKEN).length;
    const skipped = actedLogs.filter((l) => l.status === DoseStatus.SKIPPED).length;
    const missed = actedLogs.filter((l) => l.status === DoseStatus.MISSED).length;

    return {
      days,
      totalLogged,
      taken,
      skipped,
      missed,
      adherenceRate: totalLogged > 0 ? Math.round((taken / totalLogged) * 100) : 100,
    };
  }

  /**
   * Dispatched by CentralCronWorker every 5 minutes.
   * Finds doses due in the next ~5 minutes and pushes advance in-app & WebSocket notifications.
   */
  @OnEvent('cron.medication.dose-reminder')
  async handleDoseRemindersCron() {
    try {
      const now = new Date();
      const dateFormatted = now.toISOString().split('T')[0];
      const dayOfWeek = (now.getDay() === 0 ? 7 : now.getDay()).toString();

      // Find active reminders for today
      const activeReminders = await this.reminderRepo
        .createQueryBuilder('r')
        .where('r.isActive = true')
        .andWhere('r.startDate <= :today', { today: dateFormatted })
        .andWhere('(r.endDate IS NULL OR r.endDate >= :today)', { today: dateFormatted })
        .getMany();

      if (!activeReminders.length) return;

      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      for (const reminder of activeReminders) {
        if (
          reminder.daysOfWeek &&
          reminder.daysOfWeek.length > 0 &&
          !reminder.daysOfWeek.includes(dayOfWeek)
        ) {
          continue;
        }

        for (const timeStr of reminder.scheduleTimes) {
          const [h, m] = timeStr.split(':').map(Number);
          const scheduledMinutes = h * 60 + m;
          const diffMinutes = scheduledMinutes - currentMinutes;

          // Target doses scheduled in the next 0 to 6 minutes (compare in local time)
          if (diffMinutes >= 0 && diffMinutes <= 6) {
            // Build as local time (no Z) so it matches what getTodayDoses stores
            const scheduledFor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);

            // Claim this dose atomically so it is notified exactly once, even though
            // the cron runs every minute over a 0–6 min window and may run on several
            // instances. A log row (PENDING) is ensured, then `notifiedAt` is set only
            // if it was still null and the dose was not already taken/skipped.
            const claimed = await this.claimDoseNotification(
              reminder.id,
              reminder.userId,
              scheduledFor,
            );
            if (!claimed) continue;

            // Dispatch in-app notification & WebSocket push
            await this.inAppChannel.send({
              userId: reminder.userId,
              category: notification_category.GENERAL_ALERT,
              type: 'MEDICATION_DOSE_REMINDER',
              title: `Rappel Médicament : ${reminder.medicationName}`,
              message: `Il est bientôt l'heure (${timeStr}) de prendre votre ${reminder.medicationName} (${reminder.dosage} ${reminder.unit || ''}).`,
              data: {
                type: 'MEDICATION_DOSE_REMINDER',
                link: '/User/Medications',
                reminderId: reminder.id,
                scheduledFor: scheduledFor.toISOString(),
                medicationName: reminder.medicationName,
                dosage: reminder.dosage,
                unit: reminder.unit,
                instructions: reminder.instructions,
              },
            });
          }
        }
      }
    } catch (err) {
      this.logger.error(`Error in handleDoseRemindersCron: ${err.message}`, err.stack);
    }
  }

  /**
   * Returns true if the caller won the right to notify this dose.
   * Relies on the unique index (reminderId, scheduledFor) on medication_log.
   */
  private async claimDoseNotification(
    reminderId: string,
    userId: string,
    scheduledFor: Date,
  ): Promise<boolean> {
    await this.logRepo
      .createQueryBuilder()
      .insert()
      .into(MedicationLogEntity)
      .values({ reminderId, userId, scheduledFor, status: DoseStatus.PENDING })
      .orIgnore()
      .execute();

    const result = await this.logRepo
      .createQueryBuilder()
      .update(MedicationLogEntity)
      .set({ notifiedAt: () => 'now()' })
      .where('"reminderId" = :reminderId', { reminderId })
      .andWhere('"scheduledFor" = :scheduledFor', { scheduledFor })
      .andWhere('"notifiedAt" IS NULL')
      .andWhere('status = :pending', { pending: DoseStatus.PENDING })
      .execute();

    return (result.affected ?? 0) > 0;
  }
}
