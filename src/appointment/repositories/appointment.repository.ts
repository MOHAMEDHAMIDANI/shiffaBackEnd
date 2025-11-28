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

    // ==================== APPOINTMENT ENTITY CRUD ====================

    async createAppointment(dto: CreateAppointmentDto): Promise<AppointmentEntity> {
        const entity = this.appointmentRepository.create(dto as any);
        return this.appointmentRepository.save(entity as any);
    }

    async findAppointmentById(id: string): Promise<AppointmentEntity | null> {
        return this.appointmentRepository.findOne({ where: { id } as any, relations: ['user', 'doctor', 'clinic', 'slot'] });
    }

    // Backwards-compatible alias used by some services
    async findOneById(id: string): Promise<AppointmentEntity | null> {
        return this.findAppointmentById(id);
    }
    async findAllAppointments(): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ order: { createdAt: 'DESC' } as any });
    }

    async updateAppointment(id: string, dto: UpdateAppointmentDto): Promise<AppointmentEntity> {
        const existing = await this.findAppointmentById(id);
        if (!existing) throw new NotFoundException('Appointment not found');
        Object.assign(existing, dto);
        return this.appointmentRepository.save(existing as any);
    }

    async removeAppointment(id: string): Promise<void> {
        const res = await this.appointmentRepository.delete(id);
        if (!res.affected) throw new NotFoundException('Appointment not found');
    }


    async findAppointmentsByUser(userId: string): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { userId } as any, order: { createdAt: 'DESC' } as any });
    }

    async findAppointmentsByDoctor(doctorId: string): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { doctorId } as any, order: { createdAt: 'DESC' } as any });
    }

    async findAppointmentsByClinic(clinicId: string): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { clinicId }, order: { createdAt: 'DESC' } as any });
    }

    async findAppointmentsByStatus(status: appointment_status): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({ where: { status } as any, order: { createdAt: 'DESC' } as any });
    }

    async findAppointmentsByDateRange(startDate: Date, endDate: Date): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({
            where: {
                createdAt: Between(startDate, endDate) as any,
            },
            order: { createdAt: 'DESC' } as any,
        });
    }

    async findUpcomingAppointmentsByUser(userId: string): Promise<AppointmentEntity[]> {
        const now = new Date();
        return this.appointmentRepository.find({
            where: {
                userId,
                status: appointment_status.PENDING as any,
            } as any,
            relations: ['slot'],
            order: { createdAt: 'ASC' } as any,
        });
    }

    async findAppointmentsBySlotId(slotId: string): Promise<AppointmentEntity | null> {
        return this.appointmentRepository.findOne({ where: { slotId } as any });
    }
    async createAppointmentForOccurrence(recurring: RecurringAppointmentEntity, occurrence: { date: Date, time: Date }) {
        // const day = this.appointmentDayRepository.createDay({ clinicId: recurring.clinicId, date: occurrence.date, doctorId: recurring.doctorId })
        // const nextSlot = this.appointmentSlotRepository.createSlot({})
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
            .andWhere('slot.startTime <= :future', { future: sevenDaysAhead })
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
            .where('apt.doctorId = :doctorId', { doctorId })
            .andWhere('slot.startTime BETWEEN :start AND :end', {
                start: startDate,
                end: endDate,
            });

        if (statuses && statuses.length > 0) {
            query.andWhere('apt.status IN (:...statuses)', { statuses });
        }

        return query.getCount();
    }
    async findAppointmentsByUserWithStatus(userId: string, status: appointment_status, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({
            where: { userId, status } as any,
            relations: ['slot', 'doctor', 'clinic'],
            skip,
            take: limit,
            order: { createdAt: 'DESC' } as any,
        });
    }

    async findAppointmentsByUserPaginated(userId: string, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository.find({
            where: { userId } as any,
            relations: ['slot', 'doctor', 'clinic'],
            skip,
            take: limit,
            order: { createdAt: 'DESC' } as any,
        });
    }

    async countUserAppointments(userId: string, status?: appointment_status): Promise<number> {
        const where: any = { userId };
        if (status) {
            where.status = status;
        }
        return this.appointmentRepository.count({ where } as any);
    }

    async findAppointmentsByDoctorAndDateRange(doctorId: string, startDate: Date, endDate: Date, skip: number, limit: number): Promise<AppointmentEntity[]> {
        return this.appointmentRepository
            .createQueryBuilder('apt')
            .innerJoinAndSelect('apt.slot', 'slot')
            .leftJoinAndSelect('apt.user', 'user')
            .where('apt.doctorId = :doctorId', { doctorId })
            .andWhere('slot.startTime BETWEEN :start AND :end', { start: startDate, end: endDate })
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
            .andWhere('slot.startTime BETWEEN :start AND :end', { start: startDate, end: endDate })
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
            .andWhere('slot.startTime BETWEEN :start AND :end', { start: startDate, end: endDate });

        if (statuses && statuses.length > 0) {
            query.andWhere('apt.status IN (:...statuses)', { statuses });
        }

        return query.getCount();
    }

    async cancelFutureRecurringAppointments(patternId: string): Promise<void> {
        await this.appointmentRepository
            .createQueryBuilder()
            .update(AppointmentEntity)
            .set({ status: appointment_status.CANCELLED as any })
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

        return this.appointmentRepository
            .createQueryBuilder('appointment')
            .leftJoin('appointment.slot', 'slot')
            .where('appointment.doctorId = :doctorId', { doctorId })
            .andWhere('slot.startTime BETWEEN :startDate AND :endDate', {
                startDate,
                endDate,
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

        return this.appointmentRepository
            .createQueryBuilder('appointment')
            .leftJoinAndSelect('appointment.slot', 'slot')
            .where('appointment.doctorId = :doctorId', { doctorId })
            .andWhere('slot.startTime < :endDate', { endDate })
            .andWhere('slot.endTime > :startDate', { startDate })
            .andWhere('appointment.status IN (:...statuses)', { statuses })
            .getMany();
    }
}
