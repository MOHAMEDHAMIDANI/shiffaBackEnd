import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual, Not } from 'typeorm';
import { RecurringAppointmentEntity } from '../entity/recurring-appointment.entity';
import { RecurringPatternEntity } from '../entity/recurring-pattern.entity';
;
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { AppointmentRepository } from './appointment.repository';
import { AppointmentSlotRepository } from './appointmentSlot.repository';
import { AppointmentDayRepository } from './appointmentDay.repository';
import { CreateRecurringPatternDto } from '../dto/create-recurring_pattern.dto';
//TODO : improve the logic and add more methods as needed for the repository 
//TODO : separate the repository into multiple repositories if it gets too large
//TODO : make it scalable for future features and add queue via bullmq and setup up the process to handle the queues 
@Injectable()
export class RecurringAppointmentRepository {
    constructor(
        @InjectRepository(RecurringAppointmentEntity)
        private readonly recurringAppointmentRepository: Repository<RecurringAppointmentEntity>,
        @InjectRepository(RecurringPatternEntity)
        private readonly recurringPatternRepository: Repository<RecurringPatternEntity>,
        @InjectQueue('appointment-generation') private queue: Queue,
        private appointmentRepository: AppointmentRepository,
    ) { }
    // ==================== RECURRING PATTERN CRUD ====================
    async createPattern(createRecurringPatternDto: CreateRecurringPatternDto): Promise<RecurringPatternEntity> {
        const entity = this.recurringPatternRepository.create(createRecurringPatternDto);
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

    async createRecurringAppointment(createRecurringPatternDto: CreateRecurringPatternDto): Promise<RecurringAppointmentEntity> {
        const entity = this.recurringAppointmentRepository.create(createRecurringPatternDto);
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

    private async generateNextOccurrences(recurringId: string, count: number) {
        const recurring = await this.recurringAppointmentRepository.findOne({
            where: { id: recurringId },
            relations: ['pattern'],
        });

        const lastAppointment = await this.appointmentRepository.findOneByRecurringPatternId(recurring.patternId);

        let nextDate = lastAppointment
            ? new Date(lastAppointment.slot.startTime)
            : new Date(recurring.startDate);

        const occurrences = [];

        for (let i = 0; i < count; i++) {
            nextDate = this.calculateNextOccurrence(nextDate, recurring.pattern);

            if (recurring.endDate && nextDate > recurring.endDate) break;

            occurrences.push({
                date: new Date(nextDate),
                time: recurring.preferredStartTime,
            });
        }

        for (const occ of occurrences) {
            await this.appointmentRepository.createAppointmentForOccurrence(recurring, occ);
        }
    }
    private calculateNextOccurrence(currentDate: Date, pattern: RecurringPatternEntity): Date {
        const next = new Date(currentDate);

        switch (pattern.frequency) {
            case 'DAILY':
                next.setDate(next.getDate() + pattern.interval);
                break;

            case 'WEEKLY':
                // Find next matching day of week
                next.setDate(next.getDate() + 1);
                while (!pattern.daysOfWeek.includes(next.getDay())) {
                    next.setDate(next.getDate() + 1);
                }
                break;

            case 'MONTHLY':
                next.setMonth(next.getMonth() + pattern.interval);
                if (pattern.dayOfMonth) {
                    next.setDate(pattern.dayOfMonth);
                }
                break;
        }

        return next;
    }
    async findRecurringAppointmentsByUserPaginated(userId: string, skip: number, limit: number): Promise<RecurringAppointmentEntity[]> {
        return this.recurringAppointmentRepository.find({
            where: { userId } as any,
            relations: ['pattern', 'doctor', 'clinic'],
            skip,
            take: limit,
            order: { createdAt: 'DESC' } as any,
        });
    }

    async countUserRecurringAppointments(userId: string): Promise<number> {
        return this.recurringAppointmentRepository.count({ where: { userId } as any });
    }
}
