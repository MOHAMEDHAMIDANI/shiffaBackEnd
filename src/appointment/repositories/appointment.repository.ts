import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual, Not } from 'typeorm';
import { AppointmentEntity } from '../entity/appointment.entity';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { AppointmentDayEntity } from '../entity/appointment-day.entity';
import { RecurringAppointmentEntity } from '../entity/recurring-appointment.entity';
import { RecurringPatternEntity } from '../entity/recurring-pattern.entity';
import { CreateAppointmentDto } from '../dto/create-appointment.dto';
import { UpdateAppointmentDto } from '../dto/update-appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { v4 as uuid } from 'uuid'
import { RecurringAppointmentRepository } from './recurringAppointment.repository';
import { AppointmentDayRepository } from './appointmentDay.repository';
import { AppointmentSlotRepository } from './appointmentSlot.repository';
//TODO : improve the logic and add more methods as needed for the repository 
//TODO : separate the repository into multiple repositories if it gets too large
//TODO : make it scalable for future features and add queue via bullmq and setup up the process to handle the queues 
@Injectable()
export class AppointmentRepository {
    constructor(
        @InjectRepository(AppointmentEntity) private readonly appointmentRepository: Repository<AppointmentEntity>,
        @InjectQueue('appointment-generation') private queue: Queue,
    ) { }

    private formatTime(d: Date): string {
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
    }

    // ==================== APPOINTMENT ENTITY CRUD ====================

    async createAppointment(dto: CreateAppointmentDto): Promise<AppointmentEntity> {
        const entity = this.appointmentRepository.create(dto );
        return this.appointmentRepository.save(entity );
    }

    async findAppointmentById(id: string): Promise<AppointmentEntity | null> {
        return this.appointmentRepository.findOne({ where: { id }, relations: ['user', 'doctor', 'clinic', 'slot'] });
    }

    // Backwards-compatible alias used by some services
    async findOneById(id: string): Promise<AppointmentEntity | null> {
        return this.findAppointmentById(id);
    }
    async findAllAppointments(): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ order: { createdAt: 'DESC' } });
    }

    async updateAppointment(id: string, dto: UpdateAppointmentDto): Promise<AppointmentEntity> {
        const existing = await this.findAppointmentById(id);
        if (!existing) throw new NotFoundException('Appointment not found');
        Object.assign(existing, dto);
        return this.appointmentRepository.save(existing );
    }

    async removeAppointment(id: string): Promise<void> {
        const res = await this.appointmentRepository.delete(id);
        if (!res.affected) throw new NotFoundException('Appointment not found');
    }


    async findAppointmentsByUser(userId: string): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { userId } , order: { createdAt: 'DESC' }  });
    }

    async findAppointmentsByDoctor(doctorId: string): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { doctorId } , order: { createdAt: 'DESC' }  });
    }

    async findAppointmentsByClinic(clinicId: string): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { clinicId }, order: { createdAt: 'DESC' }  });
    }

    async findAppointmentsByStatus(status: appointment_status): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { status } , order: { createdAt: 'DESC' }  });
    }

    async findAppointmentsByDateRange(startDate: Date, endDate: Date): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({
            where: {
                createdAt: Between(startDate, endDate) ,
            },
            order: { createdAt: 'DESC' },
        });
    }

    async findUpcomingAppointmentsByUser(userId: string): Promise<AppointmentEntity[]> {
        const now = new Date();
        return this.appointmentRepository.find({
            where: {
                userId,
                status: appointment_status.PENDING ,
            },
            relations: ['slot'],
            order: { createdAt: 'ASC' },
        });
    }

    async findAppointmentsBySlotId(slotId: string): Promise<AppointmentEntity | null> {
        return this.appointmentRepository.findOne({ where: { slotId }  });
    }
    async maintainRecurringAppointments() {
        const sevenDaysAhead = new Date();
        sevenDaysAhead.setDate(sevenDaysAhead.getDate() + 7);
        const upcomingAppointments = await this.appointmentRepository
            .createQueryBuilder('apt')
            .innerJoin('apt.slot', 'slot')
            .where('apt.isRecurring = :recurring', { recurring: true })
            .andWhere('apt.recurringPatternId IS NOT NULL')
            //TODO: this should change to the date not the start time 
            // compare using time-only string because slot.startTime column is type 'time'
            .andWhere('slot.startTime <= :future', { future: this.formatTime(sevenDaysAhead) })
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
                await this.queue.add('generate-recurring', {
                    recurringPatternId: apt.recurringPatternId,
                    count: 3 - futureCount,
                });
            }
        }
    }
    async findOneByRecurringPatternId(recurringPatternId: string) {
        return this.appointmentRepository.findOne({
            where: { recurringPatternId: recurringPatternId },
            order: { createdAt: 'DESC' },
            relations: ['slot'],
        }
        )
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
    async findAppointmentsByUserWithStatus(userId: string, status: appointment_status, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({
            where: { userId, status },
            relations: ['slot', 'doctor', 'clinic'],
            skip,
            take: limit,
            order: { createdAt: 'DESC' } ,
        });
    }

    async findAppointmentsByUserPaginated(userId: string, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({
            where: { userId } ,
            relations: ['slot', 'doctor', 'clinic'],
            skip,
            take: limit,
            order: { createdAt: 'DESC' } ,
        });
    }

    async countUserAppointments(userId: string, status?: appointment_status): Promise<number> {
        const where: any = { userId };
        if (status) {
            where.status = status;
        }
        return this.appointmentRepository.count({ where } );
    }

    async findAppointmentsByDoctorAndDateRange(doctorId: string, startDate: Date, endDate: Date, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository
            .createQueryBuilder('apt')
            .innerJoinAndSelect('apt.slot', 'slot')
            .leftJoinAndSelect('apt.user', 'user')
            .where('apt.doctorId = :doctorId', { doctorId })
                .andWhere('slot.startTime BETWEEN :start AND :end', { start: this.formatTime(startDate), end: this.formatTime(endDate) })
            .skip(skip)
            .take(limit)
            .orderBy('slot.startTime', 'ASC')
            .getMany();
    }

    async findAppointmentsByClinicAndDateRange(clinicId: string, startDate: Date, endDate: Date, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository
            .createQueryBuilder('apt')
            .innerJoinAndSelect('apt.slot', 'slot')
            .leftJoinAndSelect('apt.user', 'user')
            .leftJoinAndSelect('apt.doctor', 'doctor')
            .where('apt.clinicId = :clinicId', { clinicId })
                .andWhere('slot.startTime BETWEEN :start AND :end', { start: this.formatTime(startDate), end: this.formatTime(endDate) })
            .skip(skip)
            .take(limit)
            .orderBy('slot.startTime', 'ASC')
            .getMany();
    }

    async countAppointmentsByClinicAndDateRange(clinicId: string, startDate: Date, endDate: Date, statuses?: appointment_status[]): Promise<number> {
        const query = this.appointmentRepository
            .createQueryBuilder('apt')
            .innerJoin('apt.slot', 'slot')
            .where('apt.clinicId = :clinicId', { clinicId })
            .andWhere('slot.startTime BETWEEN :start AND :end', { start: this.formatTime(startDate), end: this.formatTime(endDate) });

        if (statuses && statuses.length > 0) {
            query.andWhere('apt.status IN (:...statuses)', { statuses });
        }

        return query.getCount();
    }

    async cancelFutureRecurringAppointments(patternId: string): Promise<void> {
        await this.appointmentRepository
            .createQueryBuilder()
            .update(AppointmentEntity)
            .set({ status: appointment_status.CANCELLED  })
            .where('recurringPatternId = :patternId', { patternId })
            .andWhere('status IN (:...statuses)', {
                statuses: [appointment_status.PENDING, appointment_status.CONFIRMED]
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

        const startTimeStr = this.formatTime(startDate);
        const endTimeStr = this.formatTime(endDate);

        return this.appointmentRepository
            .createQueryBuilder('appointment')
            .leftJoin('appointment.slot', 'slot')
            .where('appointment.doctorId = :doctorId', { doctorId })
            .andWhere('slot.startTime BETWEEN :startDate AND :endDate', {
                startDate: startTimeStr,
                endDate: endTimeStr,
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

        const startTimeStr = this.formatTime(startDate);
        const endTimeStr = this.formatTime(endDate);

        return this.appointmentRepository
            .createQueryBuilder('appointment')
            .leftJoinAndSelect('appointment.slot', 'slot')
            .where('appointment.doctorId = :doctorId', { doctorId })
            .andWhere('slot.startTime < :endDate', { endDate: endTimeStr })
            .andWhere('slot.endTime > :startDate', { startDate: startTimeStr })
            .andWhere('appointment.status IN (:...statuses)', { statuses })
            .getMany();
    }
}
