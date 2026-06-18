// ============================================
// FIXED CALENDAR SERVICE
// src/appointment/calender.service.ts
// ============================================

import { Injectable, Inject, Logger } from '@nestjs/common';
import { Response } from 'express';
import { appointment_status } from 'src/common/enum/all.enum';
import { AppointmentSlotRepository } from './repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from './repositories/appointmentDay.repository';
import { AppointmentRepository } from './repositories/appointment.repository';
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { In } from 'typeorm';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';

interface CalendarSlot {
    id: string;
    startTime: string;
    endTime: string;
    status: 'available' | 'booked' | 'blocked';
    isBooked: boolean;
    appointment?: {
        id: string;
        patientName: string;
        patientId: string;
        appointmentType: string;
        notes?: string;
        status: appointment_status;
        hasPrescription: boolean;
    };
}

interface AvailabilitySummary {
    startDate: string;
    endDate: string;
    totalWorkingDays: number;
    totalAvailableSlots: number;
    totalBookedSlots: number;
    averageAvailabilityPerDay: number;
    availabilityByDay: Array<{
        date: string;
        availableSlots: number;
        bookedSlots: number;
        totalSlots: number;
    }>;
}

interface CalendarDay {
    date: string; // Changed to string (YYYY-MM-DD) to avoid timezone issues
    dayOfWeek: number;
    dayName: string;
    isToday: boolean;
    isPast: boolean;
    isWeekend: boolean;
    slots: CalendarSlot[];
    stats: {
        totalSlots: number;
        availableSlots: number;
        bookedSlots: number;
        blockedSlots: number;
    };
}

interface CalendarMonth {
    year: number;
    month: number;
    monthName: string;
    days: Array<{
        date: string;
        dayOfWeek: number;
        dayName: string;
        appointmentCount: number;
        availableSlotsCount: number;
        hasAvailability: boolean;
        isToday: boolean;
        isPast: boolean;
        isWeekend: boolean;
        isCurrentMonth: boolean;
    }>;
    stats: {
        totalAppointments: number;
        totalAvailableSlots: number;
        workingDays: number;
    };
}

@Injectable()
export class CalenderService {
    constructor(
        private readonly appointmentSlotRepository: AppointmentSlotRepository,
        private readonly redis: MemoryCacheService,
        private readonly appointmentDayRepository: AppointmentDayRepository,
        private readonly appointmentRepository: AppointmentRepository,
        private readonly clinicBranchRepository: ClinicBranchRepository,
    ) { }
    logger = new Logger(CalenderService.name);

    // ==================== MONTH VIEW ====================

    async getMonthView(
        clinicId: string,
        branchId: string,
        doctorId: string,
        year: number,
        month: number,
        res: Response,
    ) {
        try {
            console.log(`Received request for month view: clinicId=${clinicId}, branchId=${branchId}, doctorId=${doctorId}, year=${year}, month=${month}`);
            
            // VALIDATION: Check if clinic and branch exist
            const branch = await this.clinicBranchRepository.findById(branchId);
            if (!branch) {
                return res.status(404).json({
                    success: false,
                    message: `Branch with ID ${branchId} not found.`,
                });
            }

            if (branch.clinicId !== clinicId) {
                return res.status(400).json({
                    success: false,
                    message: `Branch ${branchId} does not belong to clinic ${clinicId}.`,
                });
            }

            const cacheKey = `calendar:month:${clinicId}:${branchId}:${doctorId}:${year}:${month}`;
            this.logger.log(`Fetching month view for ${year}-${month}`);

            const cachedData = await this.redis.get(cacheKey);
            let monthData: CalendarMonth;

            if (cachedData) {
                console.log('Month view cache hit');
                monthData = JSON.parse(cachedData);
            } else {
                console.log('Month view cache miss, generating data...');
                monthData = await this.generateMonthView(clinicId, branchId, doctorId, year, month);
                await this.redis.set(cacheKey, JSON.stringify(monthData), 'EX', 900);
            }
            return res.status(200).json({
                success: true,
                data: monthData,
            });
        } catch (error) {
            console.error('Error getting month view:', error);
            return res.status(500).json({
                success: false,
                message: 'Failed to get month view',
                error: error.message,
            });
        }
    }

    private async generateMonthView(
        clinicId: string,
        branchId: string,
        doctorId: string,
        year: number,
        month: number,
    ): Promise<CalendarMonth> {
        const firstDay = new Date(year, month - 1, 1);
        // Calculate grid start (previous Sunday)
        const gridStart = new Date(firstDay);
        gridStart.setHours(0, 0, 0, 0);
        gridStart.setDate(gridStart.getDate() - gridStart.getDay());

        // Calculate grid end (42 days from start)
        const gridEnd = new Date(gridStart);
        gridEnd.setDate(gridEnd.getDate() + 41);
        gridEnd.setHours(23, 59, 59, 999);

        const startDate = gridStart;
        const endDate = gridEnd;

        this.logger.debug(`Generating/Ensuring month view from ${startDate.toISOString()} to ${endDate.toISOString()}`);

        // Ensure days and slots exist for the entire grid range
        // The repository is idempotent and will skip existing days, but ensure slots exist
        await this.appointmentDayRepository.generateDaysForDateRange(
            doctorId,
            clinicId,
            startDate,
            endDate,
            undefined,
            undefined,
            undefined,
            branchId
        );

        // Now fetch all days with their slots
        const appointmentDays = await this.appointmentDayRepository.findDaysByDoctor(
            doctorId,
            startDate,
            endDate,
            clinicId,
            branchId,
        );

        // Fetch appointments for the month
        const appointments = await this.appointmentRepository
            .createQueryBuilder('apt')
            .leftJoinAndSelect('apt.slot', 'slot')
            .leftJoinAndSelect('slot.appointmentDay', 'day')
            .where('apt.doctorId = :doctorId', { doctorId })
            .andWhere('day.branchId = :branchId', { branchId })
            .andWhere('day.date BETWEEN :start AND :end', {
                start: startDate,
                end: endDate,
            })
            .getMany();

        // Group appointments by date
        const appointmentsByDate = new Map<string, number>();
        appointments.forEach((apt) => {
            const dayDate = apt.slot?.appointmentDay?.date ?? apt.slot?.startTime;
            if (dayDate) {
                const dateKey = new Date(dayDate).toISOString().split('T')[0];
                appointmentsByDate.set(dateKey, (appointmentsByDate.get(dateKey) || 0) + 1);
            }
        });

        // Group appointment days by date
        const appointmentDaysByDate = new Map(
            appointmentDays
                .filter((d) => d.clinicId === clinicId && d.branchId === branchId)
                .map((d) => [this.formatDateLocal(new Date(d.date)), d]),
        );

        // Fetch slot counts for all days in a single query
        const slotsByDayId = new Map<string, number>();
        if (appointmentDays.length > 0) {
            const dayIds = appointmentDays.map(d => d.id);
            const slotStats = await this.appointmentSlotRepository.createQueryBuilder('slot')
                .select('slot.appointmentDayId', 'dayId')
                .addSelect('COUNT(*)', 'total')
                .addSelect("SUM(CASE WHEN slot.isBooked = false AND slot.isBlocked = false THEN 1 ELSE 0 END)", 'available')
                .where('slot.appointmentDayId IN (:...dayIds)', { dayIds })
                .groupBy('slot.appointmentDayId')
                .getRawMany();

            slotStats.forEach(stat => {
                slotsByDayId.set(stat.dayId, parseInt(stat.available) || 0);
            });
        }

        const days = [];
        let currentDate = new Date(startDate);
        let totalAppointments = 0;
        let totalAvailableSlots = 0;
        let workingDays = 0;

        while (currentDate <= endDate) {
            const dateKey = this.formatDateLocal(currentDate);
            const appointmentDay = appointmentDaysByDate.get(dateKey);
            const appointmentCount = appointmentsByDate.get(dateKey) || 0;
            const isCurrentMonth = currentDate.getMonth() === month - 1;
            const isPast = this.isPastDate(currentDate);
            const isToday = this.isToday(currentDate);
            const dayOfWeek = currentDate.getDay();

            let availableSlotsCount = 0;
            if (appointmentDay && appointmentDay.id) {
                availableSlotsCount = slotsByDayId.get(appointmentDay.id) || 0;
            }

            if (isCurrentMonth) {
                totalAppointments += appointmentCount;
                totalAvailableSlots += availableSlotsCount;
                if (appointmentDay) workingDays++;
            }

            days.push({
                date: dateKey,
                dayOfWeek,
                dayName: this.getDayName(dayOfWeek),
                appointmentCount,
                availableSlotsCount,
                hasAvailability: availableSlotsCount > 0 && !isPast,
                isToday,
                isPast,
                isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
                isCurrentMonth,
            });

            currentDate.setDate(currentDate.getDate() + 1);
        }

        return {
            year,
            month,
            monthName: this.getMonthName(month),
            days,
            stats: {
                totalAppointments,
                totalAvailableSlots,
                workingDays,
            },
        };
    }

    // ==================== WEEK VIEW ====================

    async getWeekView(clinicId: string, branchId: string, doctorId: string, startDate: Date, res: Response) {
        try {
            // VALIDATION: Check if clinic and branch exist
            const branch = await this.clinicBranchRepository.findById(branchId);
            if (!branch) {
                return res.status(404).json({
                    success: false,
                    message: `Branch with ID ${branchId} not found.`,
                });
            }

            if (branch.clinicId !== clinicId) {
                return res.status(400).json({
                    success: false,
                    message: `Branch ${branchId} does not belong to clinic ${clinicId}.`,
                });
            }

            // CRITICAL FIX: Parse date in local timezone to avoid UTC offset issues
            // When frontend sends "2026-02-01", we need to treat it as local date, not UTC
            const dateStr = startDate.toISOString ? startDate.toISOString().split('T')[0] : String(startDate);
            const [year, month, day] = dateStr.split('-').map(Number);
            const normalizedStart = new Date(year, month - 1, day, 0, 0, 0, 0);

            // Ensure we're at the start of the week (Sunday = 0)
            const dayOfWeek = normalizedStart.getDay();
            const weekStart = new Date(normalizedStart);
            weekStart.setDate(normalizedStart.getDate() - dayOfWeek);
            weekStart.setHours(0, 0, 0, 0);

            const cacheKey = `calendar:week:${clinicId}:${branchId}:${doctorId}:${this.formatDateLocal(weekStart)}`;

            this.logger.log(`Fetching week view starting from ${this.formatDateLocal(weekStart)} (received: ${dateStr})`);

            const cachedData = await this.redis.get(cacheKey);
            let weekData: CalendarDay[];

            if (cachedData) {
                weekData = JSON.parse(cachedData);
            } else {
                weekData = await this.generateWeekView(clinicId, branchId, doctorId, weekStart);
                await this.redis.set(cacheKey, JSON.stringify(weekData), 'EX', 600);
            }

            return res.status(200).json({
                success: true,
                data: weekData,
                weekStart: this.formatDateLocal(weekStart), // Return the actual week start for frontend
            });
        } catch (error) {
            console.error('Error getting week view:', error);
            return res.status(500).json({
                success: false,
                message: 'Failed to get week view',
                error: error.message,
            });
        }
    }

    private async generateWeekView(
        clinicId: string,
        branchId: string,
        doctorId: string,
        startDate: Date,
    ): Promise<CalendarDay[]> {
        const endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + 6);
        endDate.setHours(23, 59, 59, 999);

        this.logger.debug(`Generating week view from ${startDate.toISOString()} to ${endDate.toISOString()}`);

        // 1. Ensure days and slots exist
        const appointmentDays = await this.appointmentDayRepository.generateDaysForDateRange(
            doctorId,
            clinicId,
            startDate,
            endDate,
            undefined,
            undefined,
            undefined,
            branchId
        );

        // 2. Fetch all slots for all days in one query
        const dayIds = appointmentDays.map(d => d.id);
        const allSlots = dayIds.length > 0 
            ? await this.appointmentSlotRepository.find({
                where: { appointmentDayId: In(dayIds) },
                order: { slotNumber: 'ASC' }
            })
            : [];

        // 3. Fetch all appointments and related data in bulk
        const allSlotIds = allSlots.map(s => s.id);
        const apResult = allSlotIds.length > 0
            ? await this.appointmentRepository.createQueryBuilder('apt')
                .where('apt.slotId IN (:...allSlotIds)', { allSlotIds })
                .leftJoinAndSelect('apt.user', 'user')
                .leftJoin('prescription', 'rx', 'rx.appointment_id = apt.id')
                .addSelect(['rx.id', 'apt.guestName', 'apt.guestPhone', 'apt.bookingSource', 'user.phoneNumber'])
                .getRawAndEntities()
            : { entities: [], raw: [] };

        const appointmentsBySlot = new Map(apResult.entities.map(apt => [apt.slotId, apt]));
        const prescriptionMap = new Set(apResult.raw.filter((r: any) => r.rx_id).map((r: any) => r.apt_id));

        // 4. Group slots by dayId
        const slotsByDayId = new Map<string, AppointmentSlotEntity[]>();
        allSlots.forEach(slot => {
            if (!slotsByDayId.has(slot.appointmentDayId)) {
                slotsByDayId.set(slot.appointmentDayId, []);
            }
            slotsByDayId.get(slot.appointmentDayId).push(slot);
        });

        // 5. Assemble week view
        const weekDays: CalendarDay[] = [];
        const appointmentDaysByDate = new Map(
            appointmentDays.map(d => [this.formatDateLocal(new Date(d.date)), d])
        );

        for (let i = 0; i < 7; i++) {
            const currentDate = new Date(startDate);
            currentDate.setDate(startDate.getDate() + i);
            currentDate.setHours(0, 0, 0, 0);
            const dateKey = this.formatDateLocal(currentDate);
            
            const appointmentDay = appointmentDaysByDate.get(dateKey);
            
            if (!appointmentDay) {
                weekDays.push({
                    date: dateKey,
                    dayOfWeek: currentDate.getDay(),
                    dayName: this.getDayName(currentDate.getDay()),
                    isToday: this.isToday(currentDate),
                    isPast: this.isPastDate(currentDate),
                    isWeekend: currentDate.getDay() === 0 || currentDate.getDay() === 6,
                    slots: [],
                    stats: { totalSlots: 0, availableSlots: 0, bookedSlots: 0, blockedSlots: 0 }
                });
                continue;
            }

            const daySlots = slotsByDayId.get(appointmentDay.id) || [];
            const calendarSlots: CalendarSlot[] = daySlots.map(slot => {
                const appointment = appointmentsBySlot.get(slot.id);
                return {
                    id: slot.id,
                    startTime: slot.startTime,
                    endTime: slot.endTime,
                    status: slot.isBlocked ? 'blocked' : slot.isBooked ? 'booked' : 'available',
                    isBooked: slot.isBooked,
                    appointment: appointment ? {
                        id: appointment.id,
                        patientName: appointment.user 
                            ? `${appointment.user.firstName || ''} ${appointment.user.lastName || ''}`.trim()
                            : appointment.guestName || 'Unknown',
                        patientId: appointment.userId,
                        appointmentType: appointment.appointmentType,
                        notes: appointment.notes,
                        status: appointment.status,
                        hasPrescription: prescriptionMap.has(appointment.id),
                        guestName: appointment.guestName,
                        guestPhone: appointment.guestPhone,
                        bookingSource: appointment.bookingSource,
                        phoneNumber: appointment.user?.phoneNumber || null,
                    } : undefined
                };
            });

            weekDays.push({
                date: dateKey,
                dayOfWeek: currentDate.getDay(),
                dayName: this.getDayName(currentDate.getDay()),
                isToday: this.isToday(currentDate),
                isPast: this.isPastDate(currentDate),
                isWeekend: currentDate.getDay() === 0 || currentDate.getDay() === 6,
                slots: calendarSlots,
                stats: {
                    totalSlots: calendarSlots.length,
                    availableSlots: calendarSlots.filter(s => s.status === 'available').length,
                    bookedSlots: calendarSlots.filter(s => s.status === 'booked').length,
                    blockedSlots: calendarSlots.filter(s => s.status === 'blocked').length,
                }
            });
        }

        return weekDays;
    }

    // ==================== DAY VIEW ====================

    async getDayView(clinicId: string, branchId: string, doctorId: string, date: Date, res: Response) {
        try {
            // VALIDATION: Check if clinic and branch exist
            const branch = await this.clinicBranchRepository.findById(branchId);
            if (!branch) {
                return res.status(404).json({
                    success: false,
                    message: `Branch with ID ${branchId} not found.`,
                });
            }

            if (branch.clinicId !== clinicId) {
                return res.status(400).json({
                    success: false,
                    message: `Branch ${branchId} does not belong to clinic ${clinicId}.`,
                });
            }

            // CRITICAL FIX: Parse date in local timezone to avoid UTC offset issues
            const dateStr = date.toISOString ? date.toISOString().split('T')[0] : String(date);
            const [year, month, day] = dateStr.split('-').map(Number);
            const normalizedDate = new Date(year, month - 1, day, 0, 0, 0, 0);

            const cacheKey = `calendar:day:${clinicId}:${branchId}:${doctorId}:${this.formatDateLocal(normalizedDate)}`;

            const cachedData = await this.redis.get(cacheKey);
            let dayData: CalendarDay;

            if (cachedData) {
                dayData = JSON.parse(cachedData);
            } else {
                dayData = await this.generateDayData(clinicId, branchId, doctorId, normalizedDate);
                await this.redis.set(cacheKey, JSON.stringify(dayData), 'EX', 300);
            }

            return res.status(200).json({
                success: true,
                data: dayData,
            });
        } catch (error) {
            console.error('Error getting day view:', error);
            return res.status(500).json({
                success: false,
                message: 'Failed to get day view',
                error: error.message,
            } as {success: boolean; message: string; error: string;});
        }
    }

    private async generateDayData(
        clinicId: string,
        branchId: string,
        doctorId: string,
        date: Date,
    ): Promise<CalendarDay> {
        // Normalize the date to avoid timezone issues
        const normalizedDate = new Date(date);
        normalizedDate.setHours(0, 0, 0, 0);

        this.logger.debug(`Generating day data for ${this.formatDateLocal(normalizedDate)}`);

        // CRITICAL: Ensure day and slots exist (create if missing)
        const appointmentDay = await this.appointmentDayRepository.ensureDayWithSlots(
            doctorId,
            clinicId,
            this.formatDateLocal(normalizedDate),
            branchId
        );

        if (!appointmentDay) {
            const dateString = this.formatDateLocal(normalizedDate);
            return {
                date: dateString,
                dayOfWeek: normalizedDate.getDay(),
                dayName: this.getDayName(normalizedDate.getDay()),
                isToday: this.isToday(normalizedDate),
                isPast: this.isPastDate(normalizedDate),
                isWeekend: normalizedDate.getDay() === 0 || normalizedDate.getDay() === 6,
                slots: [],
                stats: {
                    totalSlots: 0,
                    availableSlots: 0,
                    bookedSlots: 0,
                    blockedSlots: 0,
                },
            };
        }

        // Fetch all slots for this day
        const slots = await this.appointmentSlotRepository.findSlotsByDay(appointmentDay.id);

        const slotIds = slots.map((s) => s.id);
        const apResult =
            slotIds.length > 0
                    ? await this.appointmentRepository
                        .createQueryBuilder('apt')
                        .where('apt.slotId IN (:...slotIds)', { slotIds })
                        .leftJoinAndSelect('apt.user', 'user')
                        .leftJoin('prescription', 'rx', 'rx.appointment_id = apt.id')
                        .addSelect(['rx.id', 'apt.guestName', 'apt.guestPhone', 'apt.bookingSource', 'user.phoneNumber'])
                        .getRawAndEntities()
                    : { entities: [], raw: [] };

        const appointments = apResult.entities;
        const rawResults = apResult.raw;
        const prescriptionMap = new Map();
        rawResults.forEach((r: any) => {
            if (r.rx_id) prescriptionMap.set(r.apt_id, true);
        });

        const appointmentsBySlot = new Map(appointments.map((apt) => [apt.slotId, apt]));

        const calendarSlots: CalendarSlot[] = slots.map((slot) => {
            const appointment = appointmentsBySlot.get(slot.id);

            return {
                id: slot.id,
                startTime: slot.startTime,
                endTime: slot.endTime,
                status: slot.isBlocked ? 'blocked' : slot.isBooked ? 'booked' : 'available',
                isBooked: slot.isBooked,
                appointment: appointment
                    ? {
                        id: appointment.id,
                        patientName: appointment.user
                            ? `${appointment.user.firstName || ''} ${appointment.user.lastName || ''}`.trim()
                            : appointment.guestName || 'Unknown',
                        patientId: appointment.userId,
                        appointmentType: appointment.appointmentType,
                        notes: appointment.notes,
                        status: appointment.status,
                        hasPrescription: prescriptionMap.has(appointment.id),
                            guestName: appointment.guestName,
                            guestPhone: appointment.guestPhone,
                            bookingSource: appointment.bookingSource,
                            phoneNumber: appointment.user?.phoneNumber || null,
                    }
                    : undefined,
            };
        });

        const stats = {
            totalSlots: calendarSlots.length,
            availableSlots: calendarSlots.filter((s) => s.status === 'available').length,
            bookedSlots: calendarSlots.filter((s) => s.status === 'booked').length,
            blockedSlots: calendarSlots.filter((s) => s.status === 'blocked').length,
        };

        // Return date as local date string (YYYY-MM-DD) to avoid timezone issues
        const dateString = this.formatDateLocal(normalizedDate);
        
        return {
            date: dateString, // Return as string to avoid timezone conversion issues
            dayOfWeek: normalizedDate.getDay(),
            dayName: this.getDayName(normalizedDate.getDay()),
            isToday: this.isToday(normalizedDate),
            isPast: this.isPastDate(normalizedDate),
            isWeekend: normalizedDate.getDay() === 0 || normalizedDate.getDay() === 6,
            slots: calendarSlots,
            stats,
        };
    }

    // ==================== AVAILABILITY GRID ====================

    async getAvailabilityGrid(
        clinicId: string,
        branchId: string,
        doctorId: string,
        startDate: Date,
        endDate: Date,
        res: Response,
    ) {
        try {
            // VALIDATION: Check if clinic and branch exist
            const branch = await this.clinicBranchRepository.findById(branchId);
            if (!branch) {
                return res.status(404).json({
                    success: false,
                    message: `Branch with ID ${branchId} not found.`,
                });
            }

            if (branch.clinicId !== clinicId) {
                return res.status(400).json({
                    success: false,
                    message: `Branch ${branchId} does not belong to clinic ${clinicId}.`,
                });
            }

            const cacheKey = `calendar:grid:${clinicId}:${branchId}:${doctorId}:${this.formatDateLocal(startDate)}:${this.formatDateLocal(endDate)}`;

            const cachedData = await this.redis.get(cacheKey);
            let gridData: any;

            if (cachedData) {
                gridData = JSON.parse(cachedData);
            } else {
                gridData = await this.generateAvailabilityGrid(clinicId, branchId, doctorId, startDate, endDate);
                await this.redis.set(cacheKey, JSON.stringify(gridData), 'EX', 600);
            }

            return res.status(200).json({
                success: true,
                data: gridData,
            });
        } catch (error) {
            console.error('Error getting availability grid:', error);
            return res.status(500).json({
                success: false,
                message: 'Failed to get availability grid',
                error: error.message,
            });
        }
    }

    private async generateAvailabilityGrid(
        clinicId: string,
        branchId: string,
        doctorId: string,
        startDate: Date,
        endDate: Date,
    ) {
        // Ensure days exist for the range
        await this.appointmentDayRepository.generateDaysForDateRange(
            doctorId,
            clinicId,
            startDate,
            endDate,
            undefined,
            undefined,
            undefined,
            branchId
        );

        const days = [];
        let currentDate = new Date(startDate);

        while (currentDate <= endDate) {

            const appointmentDay = await this.appointmentDayRepository.findDayByDoctorAndDate(
                doctorId,
                clinicId,
                branchId,
                this.formatDateLocal(currentDate),
            );

            let availableCount = 0;
            let bookedCount = 0;
            let totalCount = 0;

            if (appointmentDay && appointmentDay.clinicId === clinicId && appointmentDay.branchId === branchId) {
                const slots = await this.appointmentSlotRepository.findSlotsByDay(appointmentDay.id);
                totalCount = slots.length;
                availableCount = slots.filter((s) => !s.isBooked && !s.isBlocked).length;
                bookedCount = slots.filter((s) => s.isBooked).length;
            }

            days.push({
                date: this.formatDateLocal(currentDate),
                dayOfWeek: currentDate.getDay(),
                totalSlots: totalCount,
                availableSlots: availableCount,
                bookedSlots: bookedCount,
                availabilityPercentage: totalCount > 0 ? (availableCount / totalCount) * 100 : 0,
                hasAvailability: availableCount > 0,
                isWorkingDay: !!appointmentDay,
            });

            currentDate.setDate(currentDate.getDate() + 1);
        }

        return {
            startDate: this.formatDateLocal(startDate),
            endDate: this.formatDateLocal(endDate),
            days,
            summary: {
                totalWorkingDays: days.filter((d) => d.isWorkingDay).length,
                totalSlots: days.reduce((sum, d) => sum + d.totalSlots, 0),
                totalAvailable: days.reduce((sum, d) => sum + d.availableSlots, 0),
                totalBooked: days.reduce((sum, d) => sum + d.bookedSlots, 0),
            },
        };
    }

    // ==================== HELPER METHODS ====================

    private isPastDate(date: Date): boolean {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const checkDate = new Date(date);
        checkDate.setHours(0, 0, 0, 0);
        return checkDate < today;
    }

    private isToday(date: Date): boolean {
        const today = new Date();
        return (
            date.getDate() === today.getDate() &&
            date.getMonth() === today.getMonth() &&
            date.getFullYear() === today.getFullYear()
        );
    }

    private getDayName(dayOfWeek: number): string {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        return days[dayOfWeek];
    }

    private formatDateLocal(date: Date): string {
        // Format date as YYYY-MM-DD in LOCAL timezone (not UTC)
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    private getMonthName(month: number): string {
        const months = [
            'January',
            'February',
            'March',
            'April',
            'May',
            'June',
            'July',
            'August',
            'September',
            'October',
            'November',
            'December',
        ];
        return months[month - 1];
    }

    async invalidateDayCache(clinicId: string, branchId: string, doctorId: string, date: Date) {
        // Parse in local timezone to avoid UTC offset issues
        const dateStr = date.toISOString ? date.toISOString().split('T')[0] : String(date);
        const [year, month, day] = dateStr.split('-').map(Number);
        const normalizedDate = new Date(year, month - 1, day, 0, 0, 0, 0);
        
        const dateKey = this.formatDateLocal(normalizedDate);

        await this.redis.del(`calendar:day:${clinicId}:${branchId}:${doctorId}:${dateKey}`);
        await this.redis.del(`calendar:month:${clinicId}:${branchId}:${doctorId}:${year}:${month}`);

        const weekStart = new Date(normalizedDate);
        weekStart.setDate(normalizedDate.getDate() - normalizedDate.getDay());
        await this.redis.del(
            `calendar:week:${clinicId}:${branchId}:${doctorId}:${this.formatDateLocal(weekStart)}`,
        );
    }

    async getAvailabilitySummary(
        clinicId: string,
        branchId: string,
        doctorId: string,
        startDate: Date,
        endDate: Date,
    ): Promise<AvailabilitySummary> {
        const gridData = await this.generateAvailabilityGrid(clinicId, branchId, doctorId, startDate, endDate);

        const totalAvailable = gridData.summary.totalAvailable;
        const totalBooked = gridData.summary.totalBooked;
        const totalWorkingDays = gridData.summary.totalWorkingDays;

        return {
            startDate: this.formatDateLocal(startDate),
            endDate: this.formatDateLocal(endDate),
            totalWorkingDays,
            totalAvailableSlots: totalAvailable,
            totalBookedSlots: totalBooked,
            averageAvailabilityPerDay: totalWorkingDays > 0 ? totalAvailable / totalWorkingDays : 0,
            availabilityByDay: gridData.days.map(day => ({
                date: day.date,
                availableSlots: day.availableSlots,
                bookedSlots: day.bookedSlots,
                totalSlots: day.totalSlots,
            })),
        };
    }
}