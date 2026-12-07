import { Injectable, Logger } from '@nestjs/common';
import { In, MoreThanOrEqual, DataSource } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppointmentEntity } from '../entity/appointment.entity';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { AppointmentDayEntity } from '../entity/appointment-day.entity';
import { DoctorBranchAssociationRepository } from 'src/doctor-branch-association/doctor_branch_association.repository';
import {
  appointment_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { isSharedBranch } from 'src/clinic_branch/scheduling-mode';

/** Statuses that represent live appointments and must be kept on reset. */
const PRESERVE_APPOINTMENT_STATUSES: appointment_status[] = [
  appointment_status.PENDING,
  appointment_status.BOOKED,
  appointment_status.CONFIRMED,
  appointment_status.CHECKED_IN,
  appointment_status.IN_PROGRESS,
  appointment_status.NEEDS_RESCHEDULING,
  appointment_status.RESCHEDULED,
  appointment_status.UNPAID,
  appointment_status.PAID,
  appointment_status.PAID_PARTIALLY,
  appointment_status.UNPAID_PARTIALLY,
];

interface AppointmentToReassign {
  id: string;
  userId: string | null;
  doctorId: string;
  clinicId: string;
  status: appointment_status;
  dateKey: string;
  originalStartTime: string;
}

@Injectable()
export class ScheduleResetService {
  private readonly logger = new Logger(ScheduleResetService.name);

  constructor(
    private readonly associationRepo: DoctorBranchAssociationRepository,
    private readonly appointmentDayRepo: AppointmentDayRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
    private readonly cacheService: MemoryCacheService,
  ) {}

  async execute(
    doctorId: string,
    clinicId: string,
    branchId: string,
  ): Promise<void> {
    this.logger.log(
      `Schedule reset STARTED — doctor=${doctorId}, clinic=${clinicId}, branch=${branchId}`,
    );

    const branches = await this.clinicBranchRepository.findByIds([branchId]);
    const branch = branches[0];
    if (!branch) {
      throw new Error(`Branch ${branchId} not found`);
    }
    // One book for the facility: doctors have no own agenda here. Never build
    // one (it would be a second book); the shared book is refreshed instead.
    if (isSharedBranch(branch)) {
      await this.associationRepo.updateAssociation(doctorId, branchId, {
        scheduleNeedsReset: false,
      });
      this.logger.log(
        `Schedule reset skipped: branch ${branchId} uses one shared book`,
      );
      return;
    }

    const openingTime = this.clinicBranchRepository.normalizeTime(
      branch.openingTime as string,
      '08:00',
    );
    const closingTime = this.clinicBranchRepository.normalizeTime(
      branch.closingTime as string,
      '17:00',
    );
    const slotDuration = branch.appointmentDuration
      ? String(branch.appointmentDuration)
      : `${branch.appointmentPreferences?.defaultSlotDuration ?? 30} minutes`;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const maxDate = new Date(today);
    maxDate.setMonth(maxDate.getMonth() + 3);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let appointmentsToReassign: AppointmentToReassign[] = [];
    try {
      const futureDays = await queryRunner.manager.find(AppointmentDayEntity, {
        where: {
          doctorId,
          clinicId,
          branchId,
          date: MoreThanOrEqual(today),
        },
      });

      if (futureDays.length > 0) {
        const dayIds = futureDays.map((d) => d.id);

        const slotsToDelete = await queryRunner.manager.find(
          AppointmentSlotEntity,
          {
            where: { appointmentDayId: In(dayIds) },
            relations: ['appointmentDay'],
          },
        );

        const slotIds = slotsToDelete.map((s) => s.id);

        if (slotIds.length > 0) {
          const linkedAppointments = await queryRunner.manager.find(
            AppointmentEntity,
            {
              where: { slotId: In(slotIds) },
              relations: ['slot', 'slot.appointmentDay', 'user'],
            },
          );

          appointmentsToReassign = linkedAppointments
            // Every live appointment of this doctor's days is kept, even one that
            // carries another doctor id (old reschedules): it is on his agenda.
            .filter((app) => PRESERVE_APPOINTMENT_STATUSES.includes(app.status))
            .map((app) => ({
              id: app.id,
              userId: app.userId,
              doctorId: app.doctorId,
              clinicId: app.clinicId,
              status: app.status,
              dateKey: this.formatDateKey(app.slot!.appointmentDay!.date),
              originalStartTime: app.slot!.startTime,
            }));

          this.logger.log(
            `Unlinking ${linkedAppointments.length} appointment(s) from ${slotIds.length} slot(s) (${appointmentsToReassign.length} active appointment(s) to preserve)`,
          );

          await queryRunner.manager
            .createQueryBuilder()
            .update(AppointmentEntity)
            .set({ slotId: null })
            .where('slot_id IN (:...slotIds)', { slotIds })
            .execute();
        }

        await queryRunner.manager
          .createQueryBuilder()
          .delete()
          .from(AppointmentSlotEntity)
          .where('appointmentDayId IN (:...dayIds)', { dayIds })
          .execute();

        await queryRunner.manager
          .createQueryBuilder()
          .delete()
          .from(AppointmentDayEntity)
          .where('id IN (:...dayIds)', { dayIds })
          .execute();
      }

      await queryRunner.commitTransaction();
    } catch (err) {
      await queryRunner.rollbackTransaction();
      this.logger.error('Schedule reset failed during deletion phase', err);
      throw err;
    } finally {
      await queryRunner.release();
    }

    this.logger.log(
      `Generating new slots (${openingTime} – ${closingTime}, ${slotDuration})…`,
    );
    try {
      await this.appointmentDayRepo.generateDaysForDateRange(
        doctorId,
        clinicId,
        today,
        maxDate,
        openingTime,
        closingTime,
        slotDuration,
        branchId,
      );

      if (appointmentsToReassign.length > 0) {
        this.logger.log(
          `Reassigning ${appointmentsToReassign.length} appointment(s)…`,
        );
        await this.reassignAppointments(
          appointmentsToReassign,
          doctorId,
          clinicId,
          branchId,
        );
      }
    } finally {
      // Never lose a patient: anyone still without a slot (rebuild or move
      // failed) goes to the "needs a new time" list instead of vanishing.
      const ids = appointmentsToReassign.map((a) => a.id);
      if (ids.length) {
        await this.dataSource.query(
          `UPDATE appointment SET status = 'NEEDS_RESCHEDULING',
                  "rescheduledReason" = 'Clinic schedule was updated, suitable slot not found',
                  "statusChangedAt" = now()
            WHERE id = ANY($1) AND slot_id IS NULL AND status::text <> 'NEEDS_RESCHEDULING'`,
          [ids],
        );
      }
    }

    await this.associationRepo.updateAssociation(doctorId, branchId, {
      scheduleNeedsReset: false,
    });
    this.logger.log('scheduleNeedsReset flag cleared');

    try {
      const cachePattern = `calendar:*:${clinicId}:${branchId}:${doctorId}:*`;
      const keysToDel = await this.cacheService.keys(cachePattern);
      if (keysToDel.length > 0) {
        await this.cacheService.del(...keysToDel);
        this.logger.log(`Cleared ${keysToDel.length} calendar cache key(s)`);
      }
    } catch (err) {
      this.logger.warn('Failed to invalidate calendar cache (non-fatal)', err);
    }

    this.logger.log(
      `Schedule reset COMPLETED — doctor=${doctorId}, branch=${branchId}`,
    );
  }

  private formatDateKey(date: Date | string): string {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private normalizeTimeKey(timeStr: string): string {
    const parts = timeStr.split(':');
    return `${parts[0]?.padStart(2, '0')}:${parts[1]?.padStart(2, '0')}`;
  }

  private async reassignAppointments(
    appointments: AppointmentToReassign[],
    doctorId: string,
    clinicId: string,
    branchId: string,
  ): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let reassigned = 0;
    let needsRescheduling = 0;

    try {
      for (const app of appointments) {
        const day = await queryRunner.manager
          .createQueryBuilder(AppointmentDayEntity, 'day')
          .leftJoinAndSelect('day.doctor', 'doctor')
          .leftJoinAndSelect('doctor.user', 'user')
          .where('day.doctorId = :doctorId', { doctorId })
          .andWhere('day.clinicId = :clinicId', { clinicId })
          .andWhere('day.branchId = :branchId', { branchId })
          .andWhere('CAST(day.date AS DATE) = :dateKey', {
            dateKey: app.dateKey,
          })
          .getOne();

        let newSlot: AppointmentSlotEntity | null = null;
        const targetTime = this.normalizeTimeKey(app.originalStartTime);

        if (day) {
          const availableSlots = await queryRunner.manager.find(
            AppointmentSlotEntity,
            {
              where: {
                appointmentDayId: day.id,
                isBooked: false,
                isBlocked: false,
              },
              order: { startTime: 'ASC' },
            },
          );

          newSlot =
            availableSlots.find(
              (s) => this.normalizeTimeKey(s.startTime) === targetTime,
            ) ?? this.findClosestSlot(availableSlots, app.originalStartTime);
        }

        if (newSlot) {
          await queryRunner.manager.update(AppointmentEntity, app.id, {
            slotId: newSlot.id,
            doctorId,
            rescheduledReason: 'Clinic schedule was updated',
          });
          await queryRunner.manager.update(AppointmentSlotEntity, newSlot.id, {
            isBooked: true,
            userId: app.userId,
            status: appointment_status.BOOKED,
          });

          reassigned++;

          let doctorName = '';
          const formattedDate = app.dateKey;

          if (day?.doctor?.user) {
            doctorName =
              `${day.doctor.user.firstName || ''} ${day.doctor.user.lastName || ''}`.trim();
          }

          // Same time again: nothing changed for the patient, nobody is told
          if (this.normalizeTimeKey(newSlot.startTime) !== targetTime)
            this.eventEmitter.emit('appointment.rescheduled', {
              eventName: 'appointment.rescheduled',
              appointmentId: app.id,
              patientId: app.userId,
              doctorId: app.doctorId,
              clinicId: app.clinicId,
              channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
              context: {
                doctorName,
                date: formattedDate,
                time: newSlot.startTime.substring(0, 5),
                rescheduledBy: 'SYSTEM',
                reason: 'Clinic working hours were updated',
              },
            });
        } else {
          await queryRunner.manager.update(AppointmentEntity, app.id, {
            status: appointment_status.NEEDS_RESCHEDULING,
            rescheduledReason:
              'Clinic schedule was updated, suitable slot not found',
          });

          needsRescheduling++;

          let doctorName = '';
          const formattedDate = app.dateKey;

          if (day?.doctor?.user) {
            doctorName =
              `${day.doctor.user.firstName || ''} ${day.doctor.user.lastName || ''}`.trim();
          }

          this.eventEmitter.emit('appointment.needs_rescheduling', {
            eventName: 'appointment.needs_rescheduling',
            appointmentId: app.id,
            patientId: app.userId,
            doctorId: app.doctorId,
            clinicId: app.clinicId,
            channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
            context: {
              doctorName,
              date: formattedDate,
              reason:
                'Clinic working hours were updated and your time is no longer available',
            },
          });
        }
      }

      await queryRunner.commitTransaction();
      this.logger.log(
        `Reassignment done: ${reassigned} preserved, ${needsRescheduling} need manual rescheduling`,
      );
    } catch (err) {
      await queryRunner.rollbackTransaction();
      this.logger.error('Schedule reset failed during reassignment phase', err);
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  private findClosestSlot(
    slots: AppointmentSlotEntity[],
    originalStartTime: string,
  ): AppointmentSlotEntity | null {
    const origTimeMs = this.timeToMs(originalStartTime);
    let closest: AppointmentSlotEntity | null = null;
    let minDiff = Infinity;

    for (const slot of slots) {
      const diff = Math.abs(this.timeToMs(slot.startTime) - origTimeMs);
      if (diff < minDiff) {
        minDiff = diff;
        closest = slot;
      }
    }

    return closest;
  }

  private timeToMs(timeStr: string): number {
    const parts = timeStr.split(':');
    return (
      parseInt(parts[0], 10) * 60 * 60 * 1000 +
      parseInt(parts[1], 10) * 60 * 1000 +
      parseInt(parts[2] || '0', 10) * 1000
    );
  }
}
