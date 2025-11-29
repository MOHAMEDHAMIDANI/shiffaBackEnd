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
import { AppointmentRepository } from './appointment.repository';
import { AppointmentDayRepository } from './appointmentDay.repository';
import { RecurringAppointmentRepository } from './recurringAppointment.repository';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
//TODO : improve the logic and add more methods as needed for the repository 
//TODO : separate the repository into multiple repositories if it gets too large
//TODO : make it scalable for future features and add queue via bullmq and setup up the process to handle the queues 
@Injectable()
export class AppointmentSlotRepository {
    constructor(
        @InjectRepository(AppointmentSlotEntity) private readonly appointmentSlotRepository: Repository<AppointmentSlotEntity>,
        @InjectQueue('appointment-generation') private queue: Queue,
    ) { }
    // ==================== APPOINTMENT SLOT CRUD ====================

    async createSlot(data: Partial<AppointmentSlotEntity>): Promise<AppointmentSlotEntity> {
        const entity = this.appointmentSlotRepository.create(data );
        return this.appointmentSlotRepository.save(entity );
    }
    async createSlots(slots: Partial<AppointmentSlotEntity>[]): Promise<AppointmentSlotEntity[]> {
        const entities = this.appointmentSlotRepository.create(slots);
        return this.appointmentSlotRepository.save(entities );
    }
    async findSlotByDayAndTime(doctorId: string, clinicId: string, startTime: string, endTime: string, appointmentDayId: string): Promise<AppointmentSlotEntity> {
        return this.appointmentSlotRepository.findOne({ where: { doctorId, clinicId, startTime, endTime, appointmentDayId: appointmentDayId } });
    }
    async findSlotById(id: string): Promise<AppointmentSlotEntity | null> {
        return this.appointmentSlotRepository.findOne({ where: { id } , relations: ['appointmentDay', 'user', 'doctor', 'clinic'] });
    }

    async findAllSlots(): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({ order: { startTime: 'ASC' }  });
    }

    async updateSlot(id: string, attrs: Partial<AppointmentSlotEntity>): Promise<AppointmentSlotEntity> {
        const existing = await this.findSlotById(id);
        if (!existing) throw new NotFoundException('Slot not found');
        Object.assign(existing, attrs);
        return this.appointmentSlotRepository.save(existing );
    }

    async removeSlot(id: string): Promise<void> {
        await this.appointmentSlotRepository.delete(id);
    }

    // ==================== APPOINTMENT SLOT QUERY METHODS ====================

    async findAvailableSlots(doctorId: string, clinicId: string, date: Date): Promise<AppointmentSlotEntity[]> {
        const startOfDay = new Date(date);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(date);
        endOfDay.setHours(23, 59, 59, 999);

        const formatTime = (d: Date) => {
            const hh = String(d.getHours()).padStart(2, '0');
            const mm = String(d.getMinutes()).padStart(2, '0');
            const ss = String(d.getSeconds()).padStart(2, '0');
            return `${hh}:${mm}:${ss}`;
        };

        return this.appointmentSlotRepository.find({
            where: {
                doctorId,
                clinicId,
                // `startTime` column is type 'time' (HH:MM:SS) so compare using time-only strings
                startTime: Between(formatTime(startOfDay), formatTime(endOfDay)),
                isBooked: false,
                isBlocked: false,
            } ,
            order: { startTime: 'ASC' } ,
        });
    }

    async findSlotsByDay(appointmentDayId: string): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({
            where: { appointmentDayId } ,
            order: { slotNumber: 'ASC' } ,
        });
    }

    async findSlotsByDoctorAndDate(doctorId: string, date: Date): Promise<AppointmentSlotEntity[]> {
        const startOfDay = new Date(date);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(date);
        endOfDay.setHours(23, 59, 59, 999);

        const formatTime = (d: Date) => {
            const hh = String(d.getHours()).padStart(2, '0');
            const mm = String(d.getMinutes()).padStart(2, '0');
            const ss = String(d.getSeconds()).padStart(2, '0');
            return `${hh}:${mm}:${ss}`;
        };

        return this.appointmentSlotRepository.find({
            where: {
                doctorId,
                startTime: Between(formatTime(startOfDay), formatTime(endOfDay)),
            } ,
            order: { startTime: 'ASC' } ,
        });
    }

    async bookSlot(slotId: string, userId: string): Promise<AppointmentSlotEntity> {
        const slot = await this.findSlotById(slotId);
        if (!slot) throw new NotFoundException('Slot not found');
        if (slot.isBooked) throw new Error('Slot is already booked');
        if (slot.isBlocked) throw new Error('Slot is blocked');
        slot.isBooked = true;
        slot.userId = userId;
        slot.status = appointment_status.BOOKED ;
        return this.appointmentSlotRepository.save(slot );
    }

    async unBookSlot(slotId: string): Promise<AppointmentSlotEntity> {
        const slot = await this.findSlotById(slotId);
        if (!slot) throw new NotFoundException('Slot not found');

        slot.isBooked = false;
        slot.userId = null;
        slot.status = appointment_status.AVAILABLE ;
        return this.appointmentSlotRepository.save(slot );
    }

    async blockSlot(slotId: string, reason?: string): Promise<AppointmentSlotEntity> {
        const slot = await this.findSlotById(slotId);
        if (!slot) throw new NotFoundException('Slot not found');

        slot.isBlocked = true;
        if (reason) slot.blockedReason = reason;
        return this.appointmentSlotRepository.save(slot );
    }
    createQueryBuilder(alias: string) {
        return this.appointmentSlotRepository.createQueryBuilder(alias);
    }
}
