import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual, DataSource, EntityManager } from 'typeorm';
import { AppointmentEntity } from '../entity/appointment.entity';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { AppointmentDayEntity } from '../entity/appointment-day.entity';
import { RecurringAppointmentEntity } from '../entity/recurring-appointment.entity';
import { RecurringPatternEntity } from '../entity/recurring-pattern.entity';
import { CreateAppointmentDto } from '../dto/create-appointment.dto';
import { UpdateAppointmentDto } from '../dto/update-appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
import { CreateAppointmentDayDto } from '../dto/create-appointment_day.dto';
import { AppointmentRepository } from './appointment.repository';
import { AppointmentSlotRepository } from './appointmentSlot.repository';
import { RecurringAppointmentRepository } from './recurringAppointment.repository';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
@Injectable()
export class AppointmentDayRepository {
    private readonly logger = new Logger(AppointmentDayRepository.name);
    constructor(
        @InjectRepository(AppointmentDayEntity) private readonly appointmentDayRepository: Repository<AppointmentDayEntity>,
        @InjectQueue('appointment-generation') private queue: Queue,
        @InjectRepository(AppointmentSlotEntity) private readonly appointmentSlotRepository: Repository<AppointmentSlotEntity>,
        private readonly clinicBranchRepository: ClinicBranchRepository,
        private readonly dataSource: DataSource,
    ) { }

    /**
     * Format date as YYYY-MM-DD in local timezone (not UTC)
     * Critical for date comparisons and queries to match local date
     */
    private formatDateLocal(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    /**
     * Generate or ensure appointment day exists with slots for a given date
     * This method creates an appointment day if it doesn't exist
     * IDEMPOTENT: Safe to call multiple times for the same date
     * For past dates: Only fetches existing, never creates
     */
    async ensureDayWithSlots(doctorId: string, clinicId: string, date: string, branchId?: string): Promise<AppointmentDayEntity | null> {
        // Normalize date to avoid timezone issues - use local timezone, NOT UTC
        const normalizedDate = new Date(date);
        normalizedDate.setHours(0, 0, 0, 0);

        const isoDate = this.formatDateLocal(normalizedDate);
        this.logger.debug(`ensureDayWithSlots called for doctor=${doctorId} clinic=${clinicId} branch=${branchId} date=${isoDate}`);

        // CRITICAL: For past dates, only fetch existing - never create
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        
        if (normalizedDate < today) {
            this.logger.warn(`Past date ${isoDate}: fetching existing record only`);
            const existingDay = await this.appointmentDayRepository
                .createQueryBuilder('day')
                .where('day.doctorId = :doctorId', { doctorId })
                .andWhere('day.clinicId = :clinicId', { clinicId })
                .andWhere('day.branchId = :branchId', { branchId })
                .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
                .getOne();

            return existingDay || null;
        }

        // For today and future dates, use transaction
        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction();

        let transactionCommitted = false;

        try {
            // Check if day already exists
            const existingDay = await queryRunner.manager
                .createQueryBuilder(AppointmentDayEntity, 'day')
                .where('day.doctorId = :doctorId', { doctorId })
                .andWhere('day.clinicId = :clinicId', { clinicId })
                .andWhere('day.branchId = :branchId', { branchId })
                .andWhere('day.isActive = :isActive', { isActive: true })
                .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
                .getOne();

            if (existingDay) {
                this.logger.debug(`Day ${existingDay.id} already exists for ${isoDate}`);
                
                // Check if slots exist
                const existingSlots = await queryRunner.manager.count(AppointmentSlotEntity, {
                    where: { appointmentDayId: existingDay.id }
                });

                if (existingSlots === 0) {
                    try {
                        await this.generateSlotsForDayInTransaction(existingDay, queryRunner.manager);
                        this.logger.debug(`Generated slots for existing day ${existingDay.id}`);
                    } catch (genErr) {
                        this.logger.error(`Failed generating slots for day ${existingDay.id}: ${genErr?.message || genErr}`);
                    }
                }

                await queryRunner.commitTransaction();
                transactionCommitted = true;
                return existingDay;
            }

            // Day doesn't exist - create it with branch defaults
            let startTime = '08:00:00';
            let endTime = '17:00:00';
            let slotDuration = '30 minutes';
            let maxPatients = 1;

            if (branchId) {
                try {
                    const branches = await this.clinicBranchRepository.findByIds([branchId]);
                    const branch = branches && branches.length ? branches[0] : null;
                    if (branch) {
                        startTime = branch.openingTime || startTime;
                        endTime = branch.closingTime || endTime;

                        if (branch.appointmentDuration) {
                            slotDuration = branch.appointmentDuration;
                        } else if (branch.appointmentPreferences?.defaultSlotDuration) {
                            slotDuration = `${branch.appointmentPreferences.defaultSlotDuration} minutes`;
                        }

                        maxPatients = branch.appointmentPreferences?.maxPatientsPerSlot ?? maxPatients;
                        this.logger.debug(`Using branch defaults: start=${startTime} end=${endTime} duration=${slotDuration} maxPatients=${maxPatients}`);
                    }
                } catch (err) {
                    this.logger.warn(`Failed to fetch branch defaults: ${err?.message || err}`);
                }
            }

            // Create the appointment day within transaction
            const dayEntity = queryRunner.manager.create(AppointmentDayEntity, {
                doctorId,
                clinicId,
                branchId,
                date: normalizedDate,
                startTime,
                endTime,
                slotDuration,
                maxPatientsPerSlot: maxPatients,
                isActive: true,
            });

            let day: AppointmentDayEntity;
            
            try {
                day = await queryRunner.manager.save(dayEntity);
                this.logger.debug(`Created appointment day ${day.id} for ${isoDate}`);
            } catch (insertErr) {
                // Handle duplicate key error - record was created concurrently
                if (insertErr?.code === '23505' || insertErr?.constraint === 'UQ_d1f9d1a88fe266fb27cde916afe') {
                    this.logger.warn(`Concurrent creation detected for ${isoDate}, fetching existing record...`);
                    
                    // Rollback current transaction and use a new one to fetch
                    await queryRunner.rollbackTransaction();
                    transactionCommitted = true; // Mark as handled to prevent double rollback
                    await queryRunner.release();
                    
                    // Fetch outside of aborted transaction
                    const concurrentDay = await this.appointmentDayRepository
                        .createQueryBuilder('day')
                        .where('day.doctorId = :doctorId', { doctorId })
                        .andWhere('day.clinicId = :clinicId', { clinicId })
                        .andWhere('day.branchId = :branchId', { branchId })
                        .andWhere('day.isActive = :isActive', { isActive: true })
                        .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
                        .getOne();
                    
                    if (concurrentDay) {
                        this.logger.debug(`Found existing day ${concurrentDay.id} created by concurrent request`);
                        // Check and generate slots if needed
                        const slotsCount = await this.appointmentSlotRepository.count({
                            where: { appointmentDayId: concurrentDay.id }
                        });
                        if (slotsCount === 0) {
                            const newQueryRunner = this.dataSource.createQueryRunner();
                            await newQueryRunner.connect();
                            await newQueryRunner.startTransaction();
                            try {
                                await this.generateSlotsForDayInTransaction(concurrentDay, newQueryRunner.manager);
                                await newQueryRunner.commitTransaction();
                            } catch (slotErr) {
                                await newQueryRunner.rollbackTransaction();
                                this.logger.error(`Failed to generate slots: ${slotErr?.message || slotErr}`);
                            } finally {
                                await newQueryRunner.release();
                            }
                        }
                        return concurrentDay;
                    }
                    throw insertErr;
                } else {
                    throw insertErr;
                }
            }

            // Check if slots exist for this day
            const existingSlots = await queryRunner.manager.count(AppointmentSlotEntity, {
                where: { appointmentDayId: day.id }
            });

            this.logger.debug(`Existing slots for day ${day.id}: ${existingSlots}`);

            if (existingSlots === 0) {
                try {
                    await this.generateSlotsForDayInTransaction(day, queryRunner.manager);
                    this.logger.debug(`Generated slots for day ${day.id}`);
                } catch (genErr) {
                    this.logger.error(`Failed generating slots for day ${day.id}: ${genErr?.message || genErr}`);
                    // Don't throw - day exists even if slots failed
                }
            }

            await queryRunner.commitTransaction();
            transactionCommitted = true;
            return day;
        } catch (err) {
            // Only rollback if transaction is still active
            if (!transactionCommitted) {
                try {
                    await queryRunner.rollbackTransaction();
                } catch (rollbackErr) {
                    this.logger.error(`Failed to rollback transaction: ${rollbackErr?.message || rollbackErr}`);
                }
            }
            this.logger.error(`ensureDayWithSlots transaction failed: ${err?.message || err}`);
            throw err;
        } finally {
            await queryRunner.release();
        }
    }

    /**
     * Generate appointment days for a date range
     * IDEMPOTENT: Skips days that already exist
     * INCLUDES: Comprehensive deduplication with transaction safety
     */
    async generateDaysForDateRange(
        doctorId: string,
        clinicId: string,
        startDate: Date,
        endDate: Date,
        startTime?: string,
        endTime?: string,
        slotDuration?: string,
        branchId?: string,
    ): Promise<AppointmentDayEntity[]> {
        // Use transaction to prevent race conditions
        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction();

        try {
            const createdDays: AppointmentDayEntity[] = [];

            // Normalize start and end dates
            const start = new Date(startDate);
            start.setHours(0, 0, 0, 0);

            const end = new Date(endDate);
            end.setHours(0, 0, 0, 0);

            this.logger.debug(`Generating days from ${start.toISOString().split('T')[0]} to ${end.toISOString().split('T')[0]}`);

            // Get branch defaults if available
            let defaultStartTime = startTime || '08:00:00';
            let defaultEndTime = endTime || '17:00:00';
            let defaultSlotDuration = slotDuration || '30 minutes';
            let defaultMaxPatients = 1;

            if (branchId) {
                try {
                    const branches = await this.clinicBranchRepository.findByIds([branchId]);
                    const branch = branches && branches.length ? branches[0] : null;
                    if (branch) {
                        defaultStartTime = branch.openingTime || defaultStartTime;
                        defaultEndTime = branch.closingTime || defaultEndTime;

                        if (branch.appointmentDuration) {
                            defaultSlotDuration = branch.appointmentDuration;
                        } else if (branch.appointmentPreferences?.defaultSlotDuration) {
                            defaultSlotDuration = `${branch.appointmentPreferences.defaultSlotDuration} minutes`;
                        }

                        defaultMaxPatients = branch.appointmentPreferences?.maxPatientsPerSlot ?? defaultMaxPatients;
                    }
                } catch (err) {
                    this.logger.warn(`Failed to fetch branch defaults: ${err?.message || err}`);
                }
            }

            // CRITICAL: Fetch ALL existing days for this range in one query WITHIN TRANSACTION
            const existingDays = await queryRunner.manager
                .createQueryBuilder(AppointmentDayEntity, 'day')
                .where('day.doctorId = :doctorId', { doctorId })
                .andWhere('day.clinicId = :clinicId', { clinicId })
                .andWhere('day.branchId = :branchId', { branchId })
                .andWhere('CAST(day.date AS DATE) >= CAST(:start AS DATE)', { start })
                .andWhere('CAST(day.date AS DATE) <= CAST(:end AS DATE)', { end })
                .andWhere('day.isActive = :isActive', { isActive: true })
                .getMany();

            // Create a Set of existing dates for O(1) lookups
            const existingDatesSet = new Set(
                existingDays.map(d => {
                    const dDate = new Date(d.date);
                    dDate.setHours(0, 0, 0, 0);
                    return dDate.toISOString().split('T')[0];
                })
            );

            this.logger.debug(`Found ${existingDays.length} existing days in range`);

            // Add existing days to return array
            createdDays.push(...existingDays);

            const current = new Date(start);
            const daysToCreate: Partial<AppointmentDayEntity>[] = [];

            // Get today's date (normalized to start of day) for comparison
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            // Collect all days that need to be created (only future dates)
            while (current <= end) {
                const isoDate = current.toISOString().split('T')[0];
                
                // CRITICAL: Only generate days for today or future dates, not past dates
                const currentDateNormalized = new Date(current);
                currentDateNormalized.setHours(0, 0, 0, 0);
                
                if (!existingDatesSet.has(isoDate) && currentDateNormalized >= today) {
                    // Collect days to create (only future dates)
                    daysToCreate.push({
                        doctorId,
                        clinicId,
                        branchId,
                        date: new Date(current),
                        startTime: defaultStartTime,
                        endTime: defaultEndTime,
                        slotDuration: defaultSlotDuration,
                        maxPatientsPerSlot: defaultMaxPatients,
                        isActive: true,
                    });
                }

                current.setDate(current.getDate() + 1);
            }

            // Batch create all new days if any WITHIN TRANSACTION
            if (daysToCreate.length > 0) {
                try {
                    this.logger.debug(`Creating ${daysToCreate.length} new days in batch`);
                    
                    // Use orIgnore to handle unique constraint violations gracefully
                    await queryRunner.manager
                        .createQueryBuilder()
                        .insert()
                        .into(AppointmentDayEntity)
                        .values(daysToCreate)
                        .orIgnore()
                        .execute();

                    // Fetch the newly created days (and any that already existed)
                    const allDaysInRange = await queryRunner.manager
                        .createQueryBuilder(AppointmentDayEntity, 'day')
                        .where('day.doctorId = :doctorId', { doctorId })
                        .andWhere('day.clinicId = :clinicId', { clinicId })
                        .andWhere('day.branchId = :branchId', { branchId })
                        .andWhere('CAST(day.date AS DATE) >= CAST(:start AS DATE)', { start })
                        .andWhere('CAST(day.date AS DATE) <= CAST(:end AS DATE)', { end })
                        .andWhere('day.isActive = :isActive', { isActive: true })
                        .getMany();

                    // Find newly created days (those not in existingDays)
                    const existingDayIds = new Set(existingDays.map(d => d.id));
                    const newlyCreatedDays = allDaysInRange.filter(d => !existingDayIds.has(d.id));

                    createdDays.push(...allDaysInRange);
                    this.logger.debug(`Successfully created ${newlyCreatedDays.length} new days, total ${allDaysInRange.length} days in range`);
                    
                    // CRITICAL: Generate slots for ALL days in range that don't have slots (within transaction)
                    for (const day of allDaysInRange) {
                        try {
                            const slotCount = await queryRunner.manager.count(AppointmentSlotEntity, {
                                where: { appointmentDayId: day.id }
                            });
                            
                            if (slotCount === 0) {
                                await this.generateSlotsForDayInTransaction(day, queryRunner.manager);
                                this.logger.debug(`Generated slots for day ${day.id} (date: ${day.date})`);
                            }
                        } catch (slotErr) {
                            this.logger.error(`Failed to generate slots for day ${day.id}: ${slotErr?.message || slotErr}`);
                            // Don't throw - day exists even if slots failed
                        }
                    }
                } catch (err) {
                    // If unique constraint violation, that's okay - days already exist
                    if (err.code === '23505') { // PostgreSQL unique violation
                        this.logger.warn(`Duplicate days detected (race condition), fetching existing...`);
                        // Re-fetch all days to return complete list
                        const allDays = await queryRunner.manager
                            .createQueryBuilder(AppointmentDayEntity, 'day')
                            .where('day.doctorId = :doctorId', { doctorId })
                            .andWhere('day.clinicId = :clinicId', { clinicId })
                            .andWhere('day.branchId = :branchId', { branchId })
                            .andWhere('CAST(day.date AS DATE) >= CAST(:start AS DATE)', { start })
                            .andWhere('CAST(day.date AS DATE) <= CAST(:end AS DATE)', { end })
                            .andWhere('day.isActive = :isActive', { isActive: true })
                            .getMany();
                        
                        // Ensure slots exist for all days
                        for (const day of allDays) {
                            try {
                                const slotCount = await queryRunner.manager.count(AppointmentSlotEntity, {
                                    where: { appointmentDayId: day.id }
                                });
                                
                                if (slotCount === 0) {
                                    await this.generateSlotsForDayInTransaction(day, queryRunner.manager);
                                    this.logger.debug(`Generated slots for day ${day.id}`);
                                }
                            } catch (slotErr) {
                                this.logger.error(`Failed to generate slots for day ${day.id}: ${slotErr?.message || slotErr}`);
                            }
                        }
                        
                        return allDays;
                    }
                    throw err;
                }
            } else {
                // No new days to create, but ensure slots exist for existing days
                for (const day of existingDays) {
                    try {
                        const slotCount = await queryRunner.manager.count(AppointmentSlotEntity, {
                            where: { appointmentDayId: day.id }
                        });
                        
                            if (slotCount === 0) {
                                this.logger.log(`Day ${day.id} (date: ${day.date}) exists but has 0 slots. Triggering generation...`);
                                await this.generateSlotsForDayInTransaction(day, queryRunner.manager);
                                this.logger.debug(`Generated slots for existing day ${day.id} that was missing slots`);
                            }
                    } catch (slotErr) {
                        this.logger.error(`Failed to generate slots for day ${day.id}: ${slotErr?.message || slotErr}`);
                        // Don't throw - continue with other days
                    }
                }
            }

            await queryRunner.commitTransaction();
            this.logger.log(`Generated/ensured ${createdDays.length} appointment days with slots`);
            return createdDays;
        } catch (err) {
            await queryRunner.rollbackTransaction();
            this.logger.error(`generateDaysForDateRange transaction failed: ${err?.message || err}`);
            throw err;
        } finally {
            await queryRunner.release();
        }
    }

    /**
     * Generate appointment slots for a given day based on its configuration
     * IDEMPOTENT: Won't create duplicate slots if they already exist
     * Transaction-safe version for use within existing transactions
     */
    private async generateSlotsForDayInTransaction(
        day: AppointmentDayEntity,
        manager: EntityManager
    ): Promise<AppointmentSlotEntity[]> {
        // Early exit: if slots already exist for this day, don't generate again
        const existingCount = await manager.count(AppointmentSlotEntity, {
            where: { appointmentDayId: day.id }
        });

        if (existingCount > 0) {
            this.logger.debug(`Slots already exist for day ${day.id}. Skipping generation.`);
            return [];
        }

        const slots: Partial<AppointmentSlotEntity>[] = [];

        try {
            // Helper: parse time string like HH:MM or HH:MM:SS into total minutes since midnight
            const parseTimeToMinutes = (t: string) => {
                if (!t) return null;
                const m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
                if (!m) return null;
                const h = parseInt(m[1], 10);
                const mm = parseInt(m[2], 10);
                const ss = m[3] ? parseInt(m[3], 10) : 0;
                const fractionalMinutes = ss / 60;
                return Math.round(h * 60 + mm + fractionalMinutes);
            };

            const startMinutes = parseTimeToMinutes(day.startTime) ?? 8 * 60;
            const endMinutes = parseTimeToMinutes(day.endTime) ?? 17 * 60;

            // Determine slot duration in minutes
            let slotDurationMinutes = 30;
            const sd = (day.slotDuration || '').toString().trim();

            const minutesMatch = sd.match(/(\d+)\s*(minute|minutes)/i);
            const hoursMatch = sd.match(/(\d+)\s*(hour|hours)/i);
            const timeLikeMatch = sd.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);

            if (minutesMatch) {
                slotDurationMinutes = parseInt(minutesMatch[1], 10);
            } else if (hoursMatch) {
                slotDurationMinutes = parseInt(hoursMatch[1], 10) * 60;
            } else if (timeLikeMatch) {
                const parts = sd.split(':').map(Number);
                if (parts.length >= 2) {
                    slotDurationMinutes = (parts[0] || 0) * 60 + (parts[1] || 0);
                }
            } else if (/^\d+$/.test(sd)) {
                slotDurationMinutes = parseInt(sd, 10);
            }

            if (!slotDurationMinutes || slotDurationMinutes <= 0) {
                slotDurationMinutes = 30;
            }

            let currentTotalMinutes = startMinutes;
            let slotNumber = 1;

            while (currentTotalMinutes + slotDurationMinutes <= endMinutes) {
                const slotStart = new Date(day.date);
                const sh = Math.floor(currentTotalMinutes / 60);
                const sm = currentTotalMinutes % 60;
                slotStart.setHours(sh, sm, 0, 0);

                const slotEnd = new Date(slotStart);
                slotEnd.setMinutes(slotEnd.getMinutes() + slotDurationMinutes);

                const startTimeStr = `${String(slotStart.getHours()).padStart(2, '0')}:${String(slotStart.getMinutes()).padStart(2, '0')}:00`;
                const endTimeStr = `${String(slotEnd.getHours()).padStart(2, '0')}:${String(slotEnd.getMinutes()).padStart(2, '0')}:00`;

                slots.push({
                    appointmentDayId: day.id,
                    doctorId: day.doctorId,
                    clinicId: day.clinicId,
                    branchId: day.branchId,
                    startTime: startTimeStr,
                    endTime: endTimeStr,
                    slotNumber,
                    isBooked: false,
                    isBlocked: false,
                    status: appointment_status.AVAILABLE,
                });

                currentTotalMinutes += slotDurationMinutes;
                slotNumber++;
            }
        } catch (err) {
            this.logger.error('generateSlotsForDayInTransaction error: ' + (err?.message || err));
            throw err;
        }

        if (slots.length > 0) {
            try {
                await manager
                    .createQueryBuilder()
                    .insert()
                    .into(AppointmentSlotEntity)
                    .values(slots)
                    .orIgnore() // Ignore duplicates
                    .execute();

                this.logger.debug(`Generated ${slots.length} slots for day ${day.id}`);
            } catch (insertErr) {
                // Handle duplicate key errors gracefully (race condition)
                if (insertErr.code === '23505') { // Postgres duplicate key error
                    this.logger.warn(`Slots already exist for day ${day.id} (race condition)`);
                    return [];
                }
                throw insertErr;
            }
        }

        return slots as AppointmentSlotEntity[];
    }

    /**
     * Original generateSlotsForDay - now calls the transaction-safe version
     */
    private async generateSlotsForDay(day: AppointmentDayEntity): Promise<AppointmentSlotEntity[]> {
        // Use a transaction to prevent race conditions
        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction();

        try {
            const result = await this.generateSlotsForDayInTransaction(day, queryRunner.manager);
            await queryRunner.commitTransaction();
            return result;
        } catch (err) {
            await queryRunner.rollbackTransaction();
            throw err;
        } finally {
            await queryRunner.release();
        }
    }

    async createDay(createDayDto: CreateAppointmentDayDto): Promise<AppointmentDayEntity> {
        const { doctorId, clinicId, date, startTime, endTime, slotDuration, maxPatientsPerSlot, isActive, breaks } = createDayDto;
        // Normalize times to `HH:mm:ss` format (database uses `time` type)
        const normalizeTime = (t?: string, fallback = '08:00:00') => {
            if (!t) return fallback;
            if (/^\d{1,2}:\d{2}$/.test(t)) return `${t}:00`;
            if (/^\d{1,2}:\d{2}:\d{2}$/.test(t)) return t;
            return fallback;
        };

        const entity = this.appointmentDayRepository.create({
            doctorId,
            clinicId,
            date: new Date(date),
            startTime: normalizeTime(startTime, '08:00:00'),
            endTime: normalizeTime(endTime, '17:00:00'),
            slotDuration: slotDuration || '30 minutes',
            maxPatientsPerSlot: maxPatientsPerSlot || 1,
            isActive: typeof isActive === 'boolean' ? isActive : true,
            breaks: breaks || null,
        });
        return this.appointmentDayRepository.save(entity);
    }

    async findDayById(id: string): Promise<AppointmentDayEntity | null> {
        return this.appointmentDayRepository.findOne({ where: { id }, relations: ['slots', 'doctor', 'clinic'] });
    }

    async findAllDays(): Promise<AppointmentDayEntity[]> {
        return this.appointmentDayRepository.find({ order: { date: 'DESC' } });
    }

    async updateDay(id: string, attrs: Partial<AppointmentDayEntity>): Promise<AppointmentDayEntity> {
        const existing = await this.findDayById(id);
        if (!existing) throw new NotFoundException('Day not found');
        Object.assign(existing, attrs);
        return this.appointmentDayRepository.save(existing);
    }

    async removeDay(id: string): Promise<void> {
        await this.appointmentDayRepository.delete(id);
    }

    // ==================== APPOINTMENT DAY QUERY METHODS ====================

    async findDayByDoctorAndDate(doctorId: string, clinicId: string, branchId: string, date: string): Promise<AppointmentDayEntity | null> {
        // Fetch appointment day by doctor, clinic, branch and exact date match
        // Use raw query to cast date to ensure exact match (avoids timezone issues with Between operator)
        const targetDate = new Date(date);
        const isoDate = targetDate.toISOString().split('T')[0];
        console.log(`Finding day for doctor=${doctorId} clinic=${clinicId} branch=${branchId} Isoooooooooodate=${isoDate}`);
        return this.appointmentDayRepository
            .createQueryBuilder('day')
            .leftJoinAndSelect('day.slots', 'slot')
            .where('day.doctorId = :doctorId', { doctorId })
            .andWhere('day.branchId = :branchId', { branchId })
            .andWhere('day.isActive = :isActive', { isActive: true })
            .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
            .getOne();
    }

    async findDaysByDoctor(doctorId: string, startDate?: Date, endDate?: Date, clinicId?: string, branchId?: string): Promise<AppointmentDayEntity[]> {
        const where: any = { doctorId };
        if (clinicId) {
            where.clinicId = clinicId;
        }
        if (branchId) {
            where.branchId = branchId;
        }
        if (startDate && endDate) {
            where.date = Between(startDate, endDate);
        } else if (startDate) {
            where.date = MoreThanOrEqual(startDate);
        } else if (endDate) {
            where.date = LessThanOrEqual(endDate);
        }

        return this.appointmentDayRepository.find({
            where: where,
            order: { date: 'ASC' },
        });
    }

    async findActiveDaysByDoctor(doctorId: string): Promise<AppointmentDayEntity[]> {
        return this.appointmentDayRepository.find({
            where: {
                doctorId,
                isActive: true,
            },
            order: { date: 'ASC' },
        });
    }
    createQueryBuilder(alias: string) {
        return this.appointmentDayRepository.createQueryBuilder(alias);
    }

}
