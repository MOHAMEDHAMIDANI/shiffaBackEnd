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
        // Query slots joined with appointment_day so we can filter by date.
        const target = new Date(date);
        target.setHours(0, 0, 0, 0);
        const isoDate = target.toISOString().split('T')[0];

        return await this.appointmentSlotRepository
            .createQueryBuilder('slot')
            .innerJoin('slot.appointmentDay', 'day')
            .where('slot.doctorId = :doctorId', { doctorId })
            .andWhere('slot.clinicId = :clinicId', { clinicId })
            .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
            .andWhere('slot.status = :status', { status: appointment_status.AVAILABLE })
            .andWhere('slot.isBooked = :isBooked', { isBooked: false })
            .andWhere('slot.isBlocked = :isBlocked', { isBlocked: false })
            .orderBy('slot.startTime', 'ASC')
            .getMany();
    }

    async findSlotsByDay(appointmentDayId: string): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({
            where: { appointmentDayId } ,
            order: { slotNumber: 'ASC' } ,
        });
    }
    async findBookedSlotsByDay(appointmentDayId: string): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({
            where: { appointmentDayId, isBooked: true } ,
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
        // Perform an atomic update to mark slot as booked if it is not already booked/blocked
        const res = await this.appointmentSlotRepository.createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({ isBooked: true, userId: userId, status: appointment_status.BOOKED })
            .where('id = :id', { id: slotId })
            .andWhere('isBooked = :isBooked', { isBooked: false })
            .andWhere('isBlocked = :isBlocked', { isBlocked: false })
            .execute();

        if (!res.affected || res.affected === 0) {
            // re-check to give clear error
            const existing = await this.findSlotById(slotId);
            if (!existing) throw new NotFoundException('Slot not found');
            if (existing.isBlocked) throw new Error('Slot is blocked');
            if (existing.isBooked) throw new Error('Slot is already booked');
            throw new Error('Failed to book slot');
        }

        return this.findSlotById(slotId) as Promise<AppointmentSlotEntity>;
    }

    async unBookSlot(slotId: string): Promise<AppointmentSlotEntity> {
        const res = await this.appointmentSlotRepository.createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({ isBooked: false, userId: null, status: appointment_status.AVAILABLE })
            .where('id = :id', { id: slotId })
            .andWhere('isBooked = :isBooked', { isBooked: true })
            .execute();

        if (!res.affected || res.affected === 0) {
            const existing = await this.findSlotById(slotId);
            if (!existing) throw new NotFoundException('Slot not found');
            // If it was already unbooked, return as-is
            return existing;
        }

        return this.findSlotById(slotId) as Promise<AppointmentSlotEntity>;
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
