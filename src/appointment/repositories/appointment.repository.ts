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
export class AppointmentRepository {
    constructor(
        @InjectRepository(AppointmentEntity) private readonly appointmentRepository: Repository<AppointmentEntity>,
        @InjectRepository(AppointmentSlotEntity) private readonly appointmentSlotRepository: Repository<AppointmentSlotEntity>,
        @InjectRepository(AppointmentDayEntity) private readonly appointmentDayRepository: Repository<AppointmentDayEntity>,
        @InjectRepository(RecurringAppointmentEntity) private readonly recurringAppointmentRepository: Repository<RecurringAppointmentEntity>,
        @InjectRepository(RecurringPatternEntity) private readonly recurringPatternRepository: Repository<RecurringPatternEntity>
    ) { }

    // ==================== APPOINTMENT ENTITY CRUD ====================

    async createAppointment(dto: CreateAppointmentDto): Promise<AppointmentEntity> {
        const entity = this.appointmentRepository.create(dto as any);
        return this.appointmentRepository.save(entity as any);
    }

    async findAppointmentById(id: string): Promise<AppointmentEntity | null> {
        return this.appointmentRepository.findOne({ where: { id } as any, relations: ['user', 'doctor', 'clinic', 'slot'] });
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
}
