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
export class RecurringAppointmentRepository {
    constructor(
        @InjectRepository(AppointmentEntity) private readonly appointmentRepository: Repository<AppointmentEntity>,
        @InjectRepository(AppointmentSlotEntity) private readonly appointmentSlotRepository: Repository<AppointmentSlotEntity>,
        @InjectRepository(AppointmentDayEntity) private readonly appointmentDayRepository: Repository<AppointmentDayEntity>,
        @InjectRepository(RecurringAppointmentEntity) private readonly recurringAppointmentRepository: Repository<RecurringAppointmentEntity>,
        @InjectRepository(RecurringPatternEntity) private readonly recurringPatternRepository: Repository<RecurringPatternEntity>
    ) { }
    // ==================== RECURRING PATTERN CRUD ====================
    async createPattern(data: Partial<RecurringPatternEntity>): Promise<RecurringPatternEntity> {
        const entity = this.recurringPatternRepository.create(data as any);
        return this.recurringPatternRepository.save(entity as any);
    }

    async findPatternById(id: string): Promise<RecurringPatternEntity | null> {
        return this.recurringPatternRepository.findOne({ where: { id } as any, relations: ['recurringAppointments'] });
    }

    async findAllPatterns(): Promise<RecurringPatternEntity[]> {
        return this.recurringPatternRepository.find({ order: { createdAt: 'DESC' } as any });
    }

    async updatePattern(id: string, attrs: Partial<RecurringPatternEntity>): Promise<RecurringPatternEntity> {
        const existing = await this.findPatternById(id);
        if (!existing) throw new NotFoundException('Pattern not found');
        Object.assign(existing, attrs);
        return this.recurringPatternRepository.save(existing as any);
    }

    async removePattern(id: string): Promise<void> {
        await this.recurringPatternRepository.delete(id);
    }

    // ==================== RECURRING APPOINTMENT CRUD ====================

    async createRecurringAppointment(data: Partial<RecurringAppointmentEntity>): Promise<RecurringAppointmentEntity> {
        const entity = this.recurringAppointmentRepository.create(data as any);
        return this.recurringAppointmentRepository.save(entity as any);
    }

    async findRecurringAppointmentById(id: string): Promise<RecurringAppointmentEntity | null> {
        return this.recurringAppointmentRepository.findOne({ where: { id } as any, relations: ['pattern', 'user', 'doctor', 'clinic'] });
    }

    async findAllRecurringAppointments(): Promise<RecurringAppointmentEntity[]> {
        return this.recurringAppointmentRepository.find({ order: { createdAt: 'DESC' } as any });
    }

    async updateRecurringAppointment(id: string, attrs: Partial<RecurringAppointmentEntity>): Promise<RecurringAppointmentEntity> {
        const existing = await this.findRecurringAppointmentById(id);
        if (!existing) throw new NotFoundException('Recurring appointment not found');
        Object.assign(existing, attrs);
        return this.recurringAppointmentRepository.save(existing as any);
    }

    async removeRecurringAppointment(id: string): Promise<void> {
        await this.recurringAppointmentRepository.delete(id);
    }

    // ==================== RECURRING APPOINTMENT QUERY METHODS ====================

    async findRecurringAppointmentsByUser(userId: string): Promise<RecurringAppointmentEntity[]> {
        return this.recurringAppointmentRepository.find({
            where: { userId } as any,
            relations: ['pattern'],
            order: { createdAt: 'DESC' } as any,
        });
    }

    async findActiveRecurringAppointments(): Promise<RecurringAppointmentEntity[]> {
        return this.recurringAppointmentRepository.find({
            where: { isActive: true } as any,
            relations: ['pattern'],
            order: { createdAt: 'DESC' } as any,
        });
    }

    async findRecurringAppointmentsByPattern(patternId: string): Promise<RecurringAppointmentEntity[]> {
        return this.recurringAppointmentRepository.find({
            where: { patternId } as any,
            relations: ['user', 'doctor', 'clinic'],
            order: { createdAt: 'DESC' } as any,
        });
    }
}
