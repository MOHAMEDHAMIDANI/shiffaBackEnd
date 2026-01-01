import { Injectable, Logger, NotFoundException } from '@nestjs/common';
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
    logger = new Logger(AppointmentSlotRepository.name);
    /**
 * Create a single slot with deduplication check
 */
    async createSlot(data: Partial<AppointmentSlotEntity>): Promise<AppointmentSlotEntity> {
        // Check if slot already exists
        if (data.appointmentDayId && data.startTime && data.endTime) {
            const existing = await this.appointmentSlotRepository.findOne({
                where: {
                    appointmentDayId: data.appointmentDayId,
                    startTime: data.startTime,
                    endTime: data.endTime,
                }
            });

            if (existing) {
                this.logger.warn(`Slot already exists: ${existing.id}`);
                return existing;
            }
        }

        const entity = this.appointmentSlotRepository.create(data);
        return this.appointmentSlotRepository.save(entity);
    }

    /**
     * Create multiple slots with deduplication
     */
    async createSlots(slots: Partial<AppointmentSlotEntity>[]): Promise<AppointmentSlotEntity[]> {
        if (slots.length === 0) return [];

        // Group by appointmentDayId for efficient deduplication
        const slotsByDay = new Map<string, Partial<AppointmentSlotEntity>[]>();

        for (const slot of slots) {
            if (!slot.appointmentDayId) continue;

            if (!slotsByDay.has(slot.appointmentDayId)) {
                slotsByDay.set(slot.appointmentDayId, []);
            }
            slotsByDay.get(slot.appointmentDayId)!.push(slot);
        }

        const createdSlots: AppointmentSlotEntity[] = [];

        // Process each day's slots
        for (const [dayId, daySlots] of slotsByDay) {
            // Fetch existing slots for this day
            const existingSlots = await this.appointmentSlotRepository.find({
                where: { appointmentDayId: dayId }
            });

            // Create a Set of existing slot time ranges for O(1) lookup
            const existingTimeRanges = new Set(
                existingSlots.map(s => `${s.startTime}-${s.endTime}`)
            );

            // Filter out slots that already exist
            const newSlots = daySlots.filter(slot =>
                !existingTimeRanges.has(`${slot.startTime}-${slot.endTime}`)
            );

            if (newSlots.length > 0) {
                try {
                    const entities = this.appointmentSlotRepository.create(newSlots);
                    const saved = await this.appointmentSlotRepository.save(entities);
                    createdSlots.push(...saved);
                    this.logger.debug(`Created ${saved.length} new slots for day ${dayId}`);
                } catch (err) {
                    // Handle duplicate key errors gracefully
                    if (err.code === '23505') {
                        this.logger.warn(`Duplicate slots detected for day ${dayId}, skipping`);
                    } else {
                        throw err;
                    }
                }
            } else {
                this.logger.debug(`All slots already exist for day ${dayId}`);
                createdSlots.push(...existingSlots);
            }
        }

        return createdSlots;
    }

    /**
     * Find slot by day and time with exact match
     */
    async findSlotByDayAndTime(
        doctorId: string,
        clinicId: string,
        startTime: string,
        endTime: string,
        appointmentDayId: string
    ): Promise<AppointmentSlotEntity | null> {
        return this.appointmentSlotRepository.findOne({
            where: {
                doctorId,
                clinicId,
                startTime,
                endTime,
                appointmentDayId: appointmentDayId
            }
        });
    }

    /**
     * Find all slots for a day (with caching consideration)
     */
    async findSlotsByDay(appointmentDayId: string): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({
            where: { appointmentDayId },
            order: { slotNumber: 'ASC' },
        });
    }

    /**
     * Remove duplicate slots for a specific day (cleanup utility)
     */
    async removeDuplicateSlotsForDay(appointmentDayId: string): Promise<number> {
        const slots = await this.appointmentSlotRepository.find({
            where: { appointmentDayId },
            order: { startTime: 'ASC', createdAt: 'ASC' }
        });

        // Group by time range
        const slotsByTimeRange = new Map<string, AppointmentSlotEntity[]>();

        for (const slot of slots) {
            const timeKey = `${slot.startTime}-${slot.endTime}`;
            if (!slotsByTimeRange.has(timeKey)) {
                slotsByTimeRange.set(timeKey, []);
            }
            slotsByTimeRange.get(timeKey)!.push(slot);
        }

        let deletedCount = 0;

        // For each time range, keep the oldest slot and delete others
        for (const [timeKey, duplicates] of slotsByTimeRange) {
            if (duplicates.length > 1) {
                // Keep the first (oldest), delete the rest
                const toDelete = duplicates.slice(1);

                for (const slot of toDelete) {
                    // Only delete if not booked
                    if (!slot.isBooked) {
                        await this.appointmentSlotRepository.delete(slot.id);
                        deletedCount++;
                        this.logger.debug(`Deleted duplicate slot ${slot.id} for time ${timeKey}`);
                    } else {
                        this.logger.warn(`Cannot delete booked duplicate slot ${slot.id} for time ${timeKey}`);
                    }
                }
            }
        }

        this.logger.log(`Removed ${deletedCount} duplicate slots for day ${appointmentDayId}`);
        return deletedCount;
    }

    /**
     * Global cleanup: Remove all duplicate slots across all days
     */
    async cleanupAllDuplicateSlots(): Promise<number> {
        // Get all unique appointment day IDs
        const days = await this.appointmentSlotRepository
            .createQueryBuilder('slot')
            .select('DISTINCT slot.appointmentDayId', 'dayId')
            .getRawMany();

        let totalDeleted = 0;

        for (const { dayId } of days) {
            const deleted = await this.removeDuplicateSlotsForDay(dayId);
            totalDeleted += deleted;
        }

        this.logger.log(`Total duplicate slots cleaned: ${totalDeleted}`);
        return totalDeleted;
    }

    async findSlotById(id: string): Promise<AppointmentSlotEntity | null> {
        return this.appointmentSlotRepository.findOne({ where: { id }, relations: ['appointmentDay', 'user', 'doctor', 'clinic'] });
    }

    async findAllSlots(): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({ order: { startTime: 'ASC' } });
    }

    async updateSlot(id: string, attrs: Partial<AppointmentSlotEntity>): Promise<AppointmentSlotEntity> {
        const existing = await this.findSlotById(id);
        if (!existing) throw new NotFoundException('Slot not found');
        Object.assign(existing, attrs);
        return this.appointmentSlotRepository.save(existing);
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

    async findBookedSlotsByDay(appointmentDayId: string): Promise<AppointmentSlotEntity[]> {
        return this.appointmentSlotRepository.find({
            where: { appointmentDayId, isBooked: true },
            order: { slotNumber: 'ASC' },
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
            },
            order: { startTime: 'ASC' },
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
        return this.appointmentSlotRepository.save(slot);
    }
    createQueryBuilder(alias: string) {
        return this.appointmentSlotRepository.createQueryBuilder(alias);
    }
}
