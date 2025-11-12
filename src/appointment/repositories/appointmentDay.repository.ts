import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { AppointmentEntity } from '../entity/appointment.entity';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { AppointmentDayEntity } from '../entity/appointment-day.entity';
import { RecurringAppointmentEntity } from '../entity/recurring-appointment.entity';
import { RecurringPatternEntity } from '../entity/recurring-pattern.entity';
import { CreateAppointmentDto } from '../dto/create-appointment.dto';
import { UpdateAppointmentDto } from '../dto/update-appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
//TODO : improve the logic and add more methods as needed for the repository 
//TODO : separate the repository into multiple repositories if it gets too large
//TODO : make it scalable for future features and add queue via bullmq and setup up the process to handle the queues 
@Injectable()
export class AppointmentDayRepository {
    constructor(
        @InjectRepository(AppointmentEntity) private readonly appointmentRepository: Repository<AppointmentEntity>,
        @InjectRepository(AppointmentSlotEntity) private readonly appointmentSlotRepository: Repository<AppointmentSlotEntity>,
        @InjectRepository(AppointmentDayEntity) private readonly appointmentDayRepository: Repository<AppointmentDayEntity>,
        @InjectRepository(RecurringAppointmentEntity) private readonly recurringAppointmentRepository: Repository<RecurringAppointmentEntity>,
        @InjectRepository(RecurringPatternEntity) private readonly recurringPatternRepository: Repository<RecurringPatternEntity>
    ) { }
    // ==================== APPOINTMENT DAY CRUD ====================
    async createDay(data: Partial<AppointmentDayEntity>): Promise<AppointmentDayEntity> {
        const entity = this.appointmentDayRepository.create(data as any);
        return this.appointmentDayRepository.save(entity as any);
    }

    async findDayById(id: string): Promise<AppointmentDayEntity | null> {
        return this.appointmentDayRepository.findOne({ where: { id } as any, relations: ['slots', 'doctor', 'clinic'] });
    }

    async findAllDays(): Promise<AppointmentDayEntity[]> {
        return this.appointmentDayRepository.find({ order: { date: 'DESC' } as any });
    }

    async updateDay(id: string, attrs: Partial<AppointmentDayEntity>): Promise<AppointmentDayEntity> {
        const existing = await this.findDayById(id);
        if (!existing) throw new NotFoundException('Day not found');
        Object.assign(existing, attrs);
        return this.appointmentDayRepository.save(existing as any);
    }

    async removeDay(id: string): Promise<void> {
        await this.appointmentDayRepository.delete(id);
    }

    // ==================== APPOINTMENT DAY QUERY METHODS ====================

    async findDayByDoctorAndDate(doctorId: string, date: Date): Promise<AppointmentDayEntity | null> {
        return this.appointmentDayRepository.findOne({
            where: {
                doctorId,
                date: date as any,
            } as any,
        });
    }

    async findDaysByDoctor(doctorId: string, startDate?: Date, endDate?: Date): Promise<AppointmentDayEntity[]> {
        const where: any = { doctorId };
        if (startDate && endDate) {
            where.date = Between(startDate, endDate);
        } else if (startDate) {
            where.date = MoreThanOrEqual(startDate);
        } else if (endDate) {
            where.date = LessThanOrEqual(endDate);
        }

        return this.appointmentDayRepository.find({
            where: where as any,
            order: { date: 'ASC' } as any,
        });
    }

    async findActiveDaysByDoctor(doctorId: string): Promise<AppointmentDayEntity[]> {
        return this.appointmentDayRepository.find({
            where: {
                doctorId,
                isActive: true,
            } as any,
            order: { date: 'ASC' } as any,
        });
    }
}
