import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  Between,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
} from 'typeorm';
import { AppointmentEntity } from '../entity/appointment.entity';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { AppointmentDayEntity } from '../entity/appointment-day.entity';
import { RecurringAppointmentEntity } from '../entity/recurring-appointment.entity';
import { RecurringPatternEntity } from '../entity/recurring-pattern.entity';
import { CreateAppointmentDto } from '../dto/create-appointment.dto';
import { UpdateAppointmentDto } from '../dto/update-appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
import { PgBoss } from 'pg-boss';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { v4 as uuid } from 'uuid';
import { RecurringAppointmentRepository } from './recurringAppointment.repository';
import { AppointmentDayRepository } from './appointmentDay.repository';
import { AppointmentSlotRepository } from './appointmentSlot.repository';
@Injectable()
export class AppointmentRepository {
  constructor(
    @InjectRepository(AppointmentEntity)
    private readonly appointmentRepository: Repository<AppointmentEntity>,
    @InjectPgBoss() private boss: PgBoss,
  ) {}

  private formatTime(d: Date): string {
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  // ==================== APPOINTMENT ENTITY CRUD ====================

  async createAppointment(
    dto: CreateAppointmentDto,
  ): Promise<AppointmentEntity> {
    const entity = this.appointmentRepository.create(dto);
    return this.appointmentRepository.save(entity);
  }

  async findAppointmentById(id: string): Promise<AppointmentEntity | null> {
    return this.appointmentRepository.findOne({
      where: { id },
      relations: ['user', 'doctor', 'clinic', 'slot'],
    });
  }

  // Backwards-compatible alias used by some services
  async findOneById(id: string): Promise<AppointmentEntity | null> {
    return this.findAppointmentById(id);
  }
  async findAllAppointments(): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({ order: { createdAt: 'DESC' } });
  }

  async updateAppointment(
    id: string,
    dto: UpdateAppointmentDto,
  ): Promise<AppointmentEntity> {
    const existing = await this.findAppointmentById(id);
    if (!existing) throw new NotFoundException('Appointment not found');
    Object.assign(existing, dto);
    return this.appointmentRepository.save(existing);
  }

  async removeAppointment(id: string): Promise<void> {
    const res = await this.appointmentRepository.delete(id);
    if (!res.affected) throw new NotFoundException('Appointment not found');
  }

  async findAppointmentsByUser(userId: string): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }

  async findAppointmentsByDoctor(
    doctorId: string,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { doctorId },
      order: { createdAt: 'DESC' },
    });
  }

  async findAppointmentsByClinic(
    clinicId: string,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
    });
  }

  async findAppointmentsByStatus(
    status: appointment_status,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { status },
      order: { createdAt: 'DESC' },
    });
  }

  async findAppointmentsByDateRange(
    startDate: Date,
    endDate: Date,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: {
        createdAt: Between(startDate, endDate),
      },
      order: { createdAt: 'DESC' },
    });
  }

  /** byPatient: `userId` is a patient id (acting for a family member). */
  async findUpcomingAppointmentsByUser(
    userId: string,
    byPatient = false,
  ): Promise<AppointmentEntity[]> {
    const now = new Date();
    return this.appointmentRepository.find({
      where: {
        ...(byPatient ? { patientId: userId } : { userId }),
        status: appointment_status.PENDING,
      },
      relations: ['slot'],
      order: { createdAt: 'ASC' },
    });
  }

  async findAppointmentsBySlotId(
    slotId: string,
  ): Promise<AppointmentEntity | null> {
    return this.appointmentRepository.findOne({ where: { slotId } });
  }
  async maintainRecurringAppointments() {
    const sevenDaysAhead = new Date();
    sevenDaysAhead.setDate(sevenDaysAhead.getDate() + 7);
    const futureDateStr = sevenDaysAhead.toISOString().split('T')[0];
    const upcomingAppointments = await this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoin('apt.slot', 'slot')
      .innerJoin('slot.appointmentDay', 'day')
      .where('apt.isRecurring = :recurring', { recurring: true })
      .andWhere('apt.recurringPatternId IS NOT NULL')
      // compare using the appointment_day.date to handle date ranges correctly
      .andWhere('day.date <= :futureDate', { futureDate: futureDateStr })
      .andWhere('apt.status IN (:...statuses)', {
        statuses: [appointment_status.CONFIRMED, appointment_status.PENDING],
      })
      .getMany();
    for (const apt of upcomingAppointments) {
      const futureCount = await this.appointmentRepository.count({
        where: {
          recurringPatternId: apt.recurringPatternId,
          status: Not(appointment_status.CANCELLED),
        },
      });

      // Maintain 3 future appointments
      if (futureCount < 3) {
        await this.boss.send(
          'generate-recurring',
          {
            recurringPatternId: apt.recurringPatternId,
            count: 3 - futureCount,
          },
          {
            singletonKey: `recurring-${apt.recurringPatternId}`,
          },
        );
      }
    }
  }
  async findOneByRecurringPatternId(recurringPatternId: string) {
    return this.appointmentRepository.findOne({
      where: { recurringPatternId: recurringPatternId },
      order: { createdAt: 'DESC' },
      relations: ['slot'],
    });
  }
  async countAppointmentsByDoctorAndDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses?: appointment_status[],
  ): Promise<number> {
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoin('apt.slot', 'slot')
      .where('apt.doctorId = :doctorId', { doctorId });

    // convert Date bounds to time-only strings for comparisons against time column
    const startTimeStr = this.formatTime(startDate);
    const endTimeStr = this.formatTime(endDate);

    query.andWhere('slot.startTime BETWEEN :start AND :end', {
      start: startTimeStr,
      end: endTimeStr,
    });

    if (statuses && statuses.length > 0) {
      query.andWhere('apt.status IN (:...statuses)', { statuses });
    }

    return query.getCount();
  }
  async findAppointmentsByUserWithStatus(
    userId: string,
    status: appointment_status,
    skip: number,
    limit: number,
    byPatient = false,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: { ...(byPatient ? { patientId: userId } : { userId }), status },
      relations: [
        'slot',
        'slot.appointmentDay',
        'doctor',
        'doctor.user',
        'clinic',
      ],
      skip,
      take: limit,
      order: { createdAt: 'DESC' },
    });
  }

  async findAppointmentsByUserPaginated(
    userId: string,
    skip: number,
    limit: number,
    byPatient = false,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository.find({
      where: byPatient ? { patientId: userId } : { userId },
      relations: [
        'slot',
        'slot.appointmentDay',
        'doctor',
        'doctor.user',
        'clinic',
      ],
      skip,
      take: limit,
      order: { createdAt: 'DESC' },
    });
  }

  async countUserAppointments(
    userId: string,
    status?: appointment_status,
    byPatient = false,
  ): Promise<number> {
    const where: any = byPatient ? { patientId: userId } : { userId };
    if (status) {
      where.status = status;
    }
    return this.appointmentRepository.count({ where });
  }

  async findAppointmentsByDoctorAndDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    skip: number,
    limit: number,
  ): Promise<AppointmentEntity[]> {
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];
    return this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoinAndSelect('apt.slot', 'slot')
      .innerJoinAndSelect('slot.appointmentDay', 'day')
      .leftJoinAndSelect('apt.user', 'user')
      .where('apt.doctorId = :doctorId', { doctorId })
      .andWhere('day.date BETWEEN :startDate AND :endDate', {
        startDate: startDateStr,
        endDate: endDateStr,
      })
      .skip(skip)
      .take(limit)
      .orderBy('day.date', 'ASC')
      .addOrderBy('slot.startTime', 'ASC')
      .getMany();
  }

  async findAppointmentsByClinicAndDateRange(
    clinicId: string,
    startDate: Date,
    endDate: Date,
    skip: number,
    limit: number,
    userId?: string | null,
  ): Promise<AppointmentEntity[]> {
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoinAndSelect('apt.slot', 'slot')
      .innerJoinAndSelect('slot.appointmentDay', 'day')
      .leftJoinAndSelect('apt.user', 'user')
      .leftJoinAndSelect('apt.doctor', 'doctor')
      .where('apt.clinicId = :clinicId', { clinicId })
      .andWhere('day.date BETWEEN :startDate AND :endDate', {
        startDate: startDateStr,
        endDate: endDateStr,
      });

    if (userId) {
      query.andWhere('apt.userId = :userId', { userId });
    }

    return query
      .skip(skip)
      .take(limit)
      .orderBy('day.date', 'ASC')
      .addOrderBy('slot.startTime', 'ASC')
      .getMany();
  }

  async countAppointmentsByClinicAndDateRange(
    clinicId: string,
    startDate: Date,
    endDate: Date,
    statuses?: appointment_status[],
    userId?: string | null,
  ): Promise<number> {
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoin('apt.slot', 'slot')
      .innerJoin('slot.appointmentDay', 'day')
      .where('apt.clinicId = :clinicId', { clinicId })
      .andWhere('day.date BETWEEN :startDate AND :endDate', {
        startDate: startDateStr,
        endDate: endDateStr,
      });

    if (userId) {
      query.andWhere('apt.userId = :userId', { userId });
    }

    if (statuses && statuses.length > 0) {
      query.andWhere('apt.status IN (:...statuses)', { statuses });
    }

    return query.getCount();
  }

  async cancelFutureRecurringAppointments(patternId: string): Promise<void> {
    await this.appointmentRepository
      .createQueryBuilder()
      .update(AppointmentEntity)
      .set({ status: appointment_status.CANCELLED })
      .where('recurringPatternId = :patternId', { patternId })
      .andWhere('status IN (:...statuses)', {
        statuses: [appointment_status.PENDING, appointment_status.CONFIRMED],
      })
      .execute();
  }
  createQueryBuilder(alias: string) {
    return this.appointmentRepository.createQueryBuilder(alias);
  }

  async countDoctorAppointmentsInRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses: appointment_status[],
  ): Promise<number> {
    if (!statuses?.length) {
      return 0;
    }
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];

    return this.appointmentRepository
      .createQueryBuilder('appointment')
      .leftJoin('appointment.slot', 'slot')
      .leftJoin('slot.appointmentDay', 'day')
      .where('appointment.doctorId = :doctorId', { doctorId })
      .andWhere('day.date BETWEEN :startDate AND :endDate', {
        startDate: startDateStr,
        endDate: endDateStr,
      })
      .andWhere('appointment.status IN (:...statuses)', { statuses })
      .getCount();
  }

  async findDoctorAppointmentsWithSlotsInRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses: appointment_status[],
  ): Promise<AppointmentEntity[]> {
    if (!statuses?.length) {
      return [];
    }
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];

    return this.appointmentRepository
      .createQueryBuilder('appointment')
      .leftJoinAndSelect('appointment.slot', 'slot')
      .leftJoinAndSelect('slot.appointmentDay', 'day')
      .where('appointment.doctorId = :doctorId', { doctorId })
      .andWhere('day.date BETWEEN :startDate AND :endDate', {
        startDate: startDateStr,
        endDate: endDateStr,
      })
      .andWhere('appointment.status IN (:...statuses)', { statuses })
      .getMany();
  }
  async findAppointmentsByUserAndBranch(
    userId: string,
    branchId: string,
    skip: number,
    limit: number,
    status?: appointment_status,
    byPatient = false,
  ): Promise<AppointmentEntity[]> {
    const query = this.createQueryBuilder('apt')
      .leftJoinAndSelect('apt.slot', 'slot')
      .leftJoinAndSelect('slot.appointmentDay', 'day')
      .leftJoinAndSelect('apt.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'docUser')
      .leftJoinAndSelect('apt.clinic', 'clinic')
      .where(byPatient ? 'apt.patientId = :userId' : 'apt.userId = :userId', { userId })
      .andWhere('day.branchId = :branchId', { branchId });

    if (status) {
      query.andWhere('apt.status = :status', { status });
    }

    return query
      .orderBy('day.date', 'DESC')
      .addOrderBy('slot.startTime', 'ASC')
      .skip(skip)
      .take(limit)
      .getMany();
  }

  async countUserAppointmentsByBranch(
    userId: string,
    branchId: string,
    status?: appointment_status,
    byPatient = false,
  ): Promise<number> {
    const query = this.createQueryBuilder('apt')
      .leftJoin('apt.slot', 'slot')
      .leftJoin('slot.appointmentDay', 'day')
      .where(byPatient ? 'apt.patientId = :userId' : 'apt.userId = :userId', { userId })
      .andWhere('day.branchId = :branchId', { branchId });

    if (status) {
      query.andWhere('apt.status = :status', { status });
    }

    return query.getCount();
  }

  async findAppointmentsByDoctorAndStatus(
    doctorId: string,
    status: appointment_status,
    skip: number,
    limit: number,
    clinicId?: string,
    branchId?: string,
  ): Promise<AppointmentEntity[]> {
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .leftJoinAndSelect('apt.user', 'user')
      .leftJoinAndSelect('apt.doctor', 'doctor')
      .leftJoinAndSelect('apt.slot', 'slot')
      .leftJoinAndSelect('slot.appointmentDay', 'day')
      .where('apt.doctorId = :doctorId', { doctorId })
      .andWhere('apt.status = :status', { status });

    if (clinicId) {
      query.andWhere('apt.clinicId = :clinicId', { clinicId });
    }
    if (branchId) {
      // also those moved out of a closed branch of the same facility (rebooked from here)
      query.andWhere(
        `(day.branchId = :branchId OR day.branchId IN (
           SELECT cb.id FROM clinic_branch cb
            WHERE cb.closed_at IS NOT NULL
              AND cb.clinic_id = (SELECT clinic_id FROM clinic_branch WHERE id = :branchId)))`,
        { branchId },
      );
    }

    return query
      .skip(skip)
      .take(limit)
      .orderBy('apt.createdAt', 'DESC')
      .getMany();
  }

  async countAppointmentsByDoctorAndStatus(
    doctorId: string,
    status: appointment_status,
    clinicId?: string,
    branchId?: string,
  ): Promise<number> {
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .leftJoin('apt.slot', 'slot')
      .leftJoin('slot.appointmentDay', 'day')
      .where('apt.doctorId = :doctorId', { doctorId })
      .andWhere('apt.status = :status', { status });

    if (clinicId) {
      query.andWhere('apt.clinicId = :clinicId', { clinicId });
    }
    if (branchId) {
      // also those moved out of a closed branch of the same facility (rebooked from here)
      query.andWhere(
        `(day.branchId = :branchId OR day.branchId IN (
           SELECT cb.id FROM clinic_branch cb
            WHERE cb.closed_at IS NOT NULL
              AND cb.clinic_id = (SELECT clinic_id FROM clinic_branch WHERE id = :branchId)))`,
        { branchId },
      );
    }

    return query.getCount();
  }

  async findAppointmentsByClinicAndStatus(
    clinicId: string,
    status: appointment_status,
    skip: number,
    limit: number,
    userId?: string,
    branchId?: string,
  ): Promise<AppointmentEntity[]> {
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .leftJoinAndSelect('apt.user', 'user')
      .leftJoinAndSelect('apt.doctor', 'doctor')
      .leftJoinAndSelect('apt.slot', 'slot')
      .leftJoinAndSelect('slot.appointmentDay', 'day')
      .where('apt.clinicId = :clinicId', { clinicId })
      .andWhere('apt.status = :status', { status });

    if (userId) {
      query.andWhere('apt.userId = :userId', { userId });
    }
    // one branch: its bookings (and the few that lost their slot)
    if (branchId) {
      query.andWhere('(day.branchId = :branchId OR apt.slotId IS NULL)', { branchId });
    }

    return query
      .skip(skip)
      .take(limit)
      .orderBy('apt.createdAt', 'DESC')
      .getMany();
  }

  async countAppointmentsByClinicAndStatus(
    clinicId: string,
    status: appointment_status,
    userId?: string,
    branchId?: string,
  ): Promise<number> {
    const query = this.appointmentRepository
      .createQueryBuilder('apt')
      .leftJoin('apt.slot', 'slot')
      .leftJoin('slot.appointmentDay', 'day')
      .where('apt.clinicId = :clinicId', { clinicId })
      .andWhere('apt.status = :status', { status });

    if (userId) {
      query.andWhere('apt.userId = :userId', { userId });
    }
    if (branchId) {
      query.andWhere('(day.branchId = :branchId OR apt.slotId IS NULL)', { branchId });
    }

    return query.getCount();
  }

  async hasActiveAppointmentForDay(
    userId: string,
    doctorId: string,
    branchId: string,
    dateStr: string,
  ): Promise<boolean> {
    const count = await this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoin('apt.slot', 'slot')
      .innerJoin('slot.appointmentDay', 'day')
      .where('apt.userId = :userId', { userId })
      .andWhere('apt.doctorId = :doctorId', { doctorId })
      .andWhere('day.branchId = :branchId', { branchId })
      .andWhere('day.date = :dateStr', { dateStr })
      .andWhere('apt.status NOT IN (:...statuses)', {
        statuses: [appointment_status.CANCELLED, appointment_status.NO_SHOW],
      })
      .getCount();

    return count > 0;
  }

  async getActiveAppointmentsForDay(
    doctorId: string,
    branchId: string,
    dateStr: string,
  ): Promise<AppointmentEntity[]> {
    return this.appointmentRepository
      .createQueryBuilder('apt')
      .innerJoin('apt.slot', 'slot')
      .innerJoin('slot.appointmentDay', 'day')
      .where('apt.doctorId = :doctorId', { doctorId })
      .andWhere('day.branchId = :branchId', { branchId })
      .andWhere('day.date = :dateStr', { dateStr })
      .andWhere('apt.status NOT IN (:...statuses)', {
        statuses: [appointment_status.CANCELLED, appointment_status.NO_SHOW],
      })
      .getMany();
  }
}
