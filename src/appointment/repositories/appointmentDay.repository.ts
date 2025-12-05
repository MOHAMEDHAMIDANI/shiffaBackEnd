import { Injectable, NotFoundException, Logger } from '@nestjs/common';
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
    ) { }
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
        return this.appointmentDayRepository.save(entity );
    }

    async findDayById(id: string): Promise<AppointmentDayEntity | null> {
        return this.appointmentDayRepository.findOne({ where: { id } , relations: ['slots', 'doctor', 'clinic'] });
    }

    async findAllDays(): Promise<AppointmentDayEntity[]> {
        return this.appointmentDayRepository.find({ order: { date: 'DESC' }  });
    }

    async updateDay(id: string, attrs: Partial<AppointmentDayEntity>): Promise<AppointmentDayEntity> {
        const existing = await this.findDayById(id);
        if (!existing) throw new NotFoundException('Day not found');
        Object.assign(existing, attrs);
        return this.appointmentDayRepository.save(existing );
    }

    async removeDay(id: string): Promise<void> {
        await this.appointmentDayRepository.delete(id);
    }

    // ==================== APPOINTMENT DAY QUERY METHODS ====================

    async findDayByDoctorAndDate(doctorId: string, date: Date): Promise<AppointmentDayEntity | null> {
        // Use raw query to cast date to ensure exact match (avoids timezone issues with Between operator)
        const targetDate = new Date(date);
        targetDate.setHours(0, 0, 0, 0);
        
        // Convert to ISO date string (YYYY-MM-DD) for exact comparison
        const isoDate = targetDate.toISOString().split('T')[0];

        return this.appointmentDayRepository
            .createQueryBuilder('day')
            .leftJoinAndSelect('day.slots', 'slot')
            .where('day.doctorId = :doctorId', { doctorId })
            .andWhere('day.isActive = :isActive', { isActive: true })
            .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
            .getOne();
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
            where: where ,
            order: { date: 'ASC' } ,
        });
    }

    async findActiveDaysByDoctor(doctorId: string): Promise<AppointmentDayEntity[]> {
        return this.appointmentDayRepository.find({
            where: {
                doctorId,
                isActive: true,
            } ,
            order: { date: 'ASC' } ,
        });
    }

        /**
         * Generate or ensure appointment day exists with slots for a given date
         * This method creates an appointment day if it doesn't exist
         */
        async ensureDayWithSlots(doctorId: string, clinicId: string, date: Date, branchId?: string): Promise<AppointmentDayEntity> {
            this.logger.debug(`ensureDayWithSlots called for doctor=${doctorId} clinic=${clinicId} date=${date} branch=${branchId}`);
                let day = await this.findDayByDoctorAndDate(doctorId, new Date(date));

                if (!day) {
                // determine defaults from branch if available
                let startTime = '08:00:00';
                let endTime = '17:00:00';
                let slotDuration = '30 minutes';
                let maxPatients = 1;

                if (branchId) {
                    const branches = await this.clinicBranchRepository.findByIds([branchId]);
                    const branch = branches && branches.length ? branches[0] : null;
                    if (branch) {
                        startTime = branch.openingTime || startTime;
                        endTime = branch.closingTime || endTime;
                        // prefer explicit appointmentDuration if present, otherwise defaultSlotDuration
                        if (branch.appointmentDuration) {
                            slotDuration = branch.appointmentDuration;
                        } else if (branch.defaultSlotDuration) {
                            slotDuration = `${branch.defaultSlotDuration} minutes`;
                        }
                        maxPatients = branch.maxPatientsPerSlot ?? maxPatients;
                        this.logger.debug(`Branch defaults: start=${startTime} end=${endTime} duration=${slotDuration} maxPatients=${maxPatients}`);
                    }
                }

                // Create a new appointment day using branch/clinic defaults
                day = await this.createDay({
                    doctorId,
                    clinicId,
                    date: new Date(date),
                    startTime: startTime,
                    endTime: endTime,
                    slotDuration: slotDuration,
                    maxPatientsPerSlot: maxPatients,
                    isActive: true,
                });

                // Generate slots for this day only if none exist yet
                try {
                    const existingSlots = await this.appointmentSlotRepository.count({ where: { appointmentDayId: day.id } });
                    this.logger.debug(`Existing slots for day ${day.id}: ${existingSlots}`);
                    if (!existingSlots) {
                        await this.generateSlotsForDay(day);
                    }
                } catch (genErr) {
                    this.logger.error(`Failed generating slots for day ${day.id}: ${genErr?.message || genErr}`);
                }
            }
            this.logger.debug(`ensureDayWithSlots returning day id=${day.id} date=${day.date}`);
            return day;
        }

        /**
         * Generate appointment slots for a given day based on its configuration
         */
        private async generateSlotsForDay(day: AppointmentDayEntity): Promise<AppointmentSlotEntity[]> {
                // Early exit: if slots already exist for this day, don't generate again
                const existingCount = await this.appointmentSlotRepository.count({ where: { appointmentDayId: day.id } });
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
                        // convert seconds to fractional minutes and round to nearest minute
                        const fractionalMinutes = ss / 60;
                        return Math.round(h * 60 + mm + fractionalMinutes);
                    };

                    const startMinutes = parseTimeToMinutes(day.startTime) ?? 8 * 60;
                    const endMinutes = parseTimeToMinutes(day.endTime) ?? 17 * 60;

                    // Determine slot duration in minutes. Accept formats like '30 minutes', '1 hour', '00:30:00', or numeric minutes
                    let slotDurationMinutes = 30;
                    const sd = (day.slotDuration || '').toString().trim();
                    const minutesMatch = sd.match(/(\d+)\s*(minute|minutes)/i);
                    const hoursMatch = sd.match(/(\d+)\s*(hour|hours)/i);
                    const timeLikeMatch = sd.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
                    const isoLikeMatch = sd.match(/^(\d{2}):(\d{2}):(\d{2})$/);
                    if (minutesMatch) {
                        slotDurationMinutes = parseInt(minutesMatch[1], 10);
                    } else if (hoursMatch) {
                        slotDurationMinutes = parseInt(hoursMatch[1], 10) * 60;
                    } else if (isoLikeMatch || timeLikeMatch) {
                        // format like '00:30:00' or '0:30' -> convert to minutes
                        const parts = sd.split(':').map(Number);
                        if (parts.length >= 2) {
                            slotDurationMinutes = (parts[0] || 0) * 60 + (parts[1] || 0);
                        }
                    } else if (/^\d+$/.test(sd)) {
                        // numeric minutes
                        slotDurationMinutes = parseInt(sd, 10);
                    }

                    if (!slotDurationMinutes || slotDurationMinutes <= 0) slotDurationMinutes = 30;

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
                    // surface parsing errors so they can be diagnosed in logs
                    this.logger.error('generateSlotsForDay error: ' + (err?.message || err));
                    throw err;
                }

            if (slots.length > 0) {
                const slotRepo = this.appointmentSlotRepository.createQueryBuilder()
                    .insert()
                    .into(AppointmentSlotEntity)
                    .values(slots);
                await slotRepo.execute();
            }

            return slots as AppointmentSlotEntity[];
        }

        /**
         * Generate appointment days and slots for a doctor across a date range
         * Useful for bulk creation of availability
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
            const createdDays: AppointmentDayEntity[] = [];
            const current = new Date(startDate);

            while (current <= endDate) {
                const day = await this.ensureDayWithSlots(doctorId, clinicId, new Date(current), branchId);
                createdDays.push(day);
                current.setDate(current.getDate() + 1);
            }

            return createdDays;
        }
    createQueryBuilder(alias: string) {
        return this.appointmentDayRepository.createQueryBuilder(alias);
    }

}
