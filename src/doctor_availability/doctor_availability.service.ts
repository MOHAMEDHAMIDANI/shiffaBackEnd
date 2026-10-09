import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { QueryDoctorAvailabilityDto } from './dto/query-doctor_availability.dto';
import { CreateDoctorAvailabilityDto } from './dto/create-doctor_availability.dto';
import { UpdateDoctorAvailabilityDto } from './dto/update-doctor_availability.dto';
import { DoctorAvailabilityRepository } from './doctor_availability.repository';
import { DoctorClinicRepository } from 'src/doctor_clinic/doctor_clinic.repository';
import { DoctorLeaveRepository } from 'src/doctor_leave/doctor_leave.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import {
  appointment_status,
  leave_request_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';
import { DoctorClinicEntity } from 'src/doctor_clinic/entity/doctor_clinic.entity';
import { AppointmentRepository } from 'src/appointment/repositories/appointment.repository';
import { ScheduleResetService } from 'src/appointment/services/schedule-reset.service';

interface TimeInterval {
  start: Date;
  end: Date;
}

@Injectable()
export class DoctorAvailabilityService {
  private readonly logger = new Logger(DoctorAvailabilityService.name);

  constructor(
    private readonly doctorAvailabilityRepository: DoctorAvailabilityRepository,
    private readonly doctorClinicRepository: DoctorClinicRepository,
    private readonly doctorLeaveRepository: DoctorLeaveRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly appointmentRepository: AppointmentRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly scheduleResetService: ScheduleResetService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async create(
    dto: CreateDoctorAvailabilityDto,
  ): Promise<DoctorAvailabilityEntity | DoctorAvailabilityEntity[]> {
    await this.doctorRepository.findOne(dto.doctorId);
    const requestedDays = this.resolveRequestedDays(dto);
    const start = this.normalizeHour(dto.startTime);
    const end = this.normalizeHour(dto.endTime);
    const breakStart = dto.breakStartTime
      ? this.normalizeHour(dto.breakStartTime)
      : null;
    const breakEnd = dto.breakEndTime
      ? this.normalizeHour(dto.breakEndTime)
      : null;

    this.validateTimeWindows(start, end, breakStart, breakEnd);

    // Check for overlapping availability on each requested day
    await this.checkOverlapsForDays(
      dto.doctorId,
      requestedDays,
      start!,
      end!,
      dto.branchId,
      dto.clinicId,
    );

    const payload: CreateDoctorAvailabilityDto = {
      ...dto,
      startTime: start,
      endTime: end,
      breakStartTime: breakStart,
      breakEndTime: breakEnd,
      slotDuration: this.sanitizeSlotDuration(dto.slotDuration) ?? '30 minutes',
    };

    const createdSchedules = await Promise.all(
      requestedDays.map((dayOfWeek) =>
        this.doctorAvailabilityRepository.create({
          ...payload,
          dayOfWeek,
        }),
      ),
    );

    // Auto-reinitialize appointment schedule for affected doctor
    await this.triggerScheduleReset(dto.doctorId, dto.clinicId, dto.branchId);

    // Notify doctor via In-App and Email
    try {
      const doctor = await this.doctorRepository.findOne(dto.doctorId);
      if (doctor?.userId) {
        this.eventEmitter.emit('doctor.schedule.changed', {
          doctorId: doctor.id,
          recipientIds: [doctor.userId],
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: {
            doctorName: `${doctor.user?.firstName || ''} ${doctor.user?.lastName || ''}`.trim() || 'Docteur',
          },
          data: {
            doctorId: doctor.id,
            branchId: dto.branchId,
            clinicId: dto.clinicId,
          },
        });
      }
    } catch (notifErr) {
      this.logger.warn(`Failed to notify doctor of schedule creation: ${notifErr.message}`);
    }

    return createdSchedules.length === 1
      ? createdSchedules[0]
      : createdSchedules;
  }

  async findAll(): Promise<DoctorAvailabilityEntity[]> {
    return this.doctorAvailabilityRepository.findAll();
  }

  async findByDoctorId(doctorId: string): Promise<DoctorAvailabilityEntity[]> {
    return this.doctorAvailabilityRepository.findSchedulesForDoctor(doctorId);
  }

  async findByClinicId(clinicId: string): Promise<DoctorAvailabilityEntity[]> {
    return this.doctorAvailabilityRepository.findByClinicId(clinicId);
  }

  async findByBranchId(branchId: string): Promise<DoctorAvailabilityEntity[]> {
    return this.doctorAvailabilityRepository.findByBranchId(branchId);
  }

  async findOne(id: string): Promise<DoctorAvailabilityEntity> {
    return this.doctorAvailabilityRepository.findById(id);
  }

  async update(
    id: string,
    dto: UpdateDoctorAvailabilityDto,
  ): Promise<DoctorAvailabilityEntity> {
    const availability = await this.doctorAvailabilityRepository.findById(id);

    if (dto.doctorId) {
      await this.doctorRepository.findOne(dto.doctorId);
    }

    const start = this.normalizeHour(dto.startTime ?? availability.startTime);
    const end = this.normalizeHour(dto.endTime ?? availability.endTime);
    const breakStart =
      dto.breakStartTime !== undefined
        ? dto.breakStartTime
          ? this.normalizeHour(dto.breakStartTime)
          : null
        : availability.breakStartTime;
    const breakEnd =
      dto.breakEndTime !== undefined
        ? dto.breakEndTime
          ? this.normalizeHour(dto.breakEndTime)
          : null
        : availability.breakEndTime;

    this.validateTimeWindows(start, end, breakStart, breakEnd);

    // Check for overlapping availability (exclude the current record being edited)
    const effectiveDoctorId = dto.doctorId ?? availability.doctorId;
    const effectiveDayOfWeek = dto.dayOfWeek ?? availability.dayOfWeek;
    const effectiveBranchId = dto.branchId ?? availability.branchId;
    const effectiveClinicId = dto.clinicId ?? availability.clinicId;

    await this.checkOverlapsForDays(
      effectiveDoctorId,
      [effectiveDayOfWeek],
      start!,
      end!,
      effectiveBranchId,
      effectiveClinicId,
      id, // exclude current record
    );

    const payload: UpdateDoctorAvailabilityDto = {
      ...dto,
      startTime: start,
      endTime: end,
      breakStartTime: breakStart,
      breakEndTime: breakEnd,
      slotDuration: this.sanitizeSlotDuration(dto.slotDuration),
    };

    const result = await this.doctorAvailabilityRepository.update(
      id,
      payload,
      availability,
    );

    // Auto-reinitialize appointment schedule for affected doctor
    await this.triggerScheduleReset(
      effectiveDoctorId,
      effectiveClinicId,
      effectiveBranchId,
    );

    // Notify doctor via In-App and Email
    try {
      const doctor = await this.doctorRepository.findOne(effectiveDoctorId);
      if (doctor?.userId) {
        this.eventEmitter.emit('doctor.schedule.changed', {
          doctorId: doctor.id,
          recipientIds: [doctor.userId],
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: {
            doctorName: `${doctor.user?.firstName || ''} ${doctor.user?.lastName || ''}`.trim() || 'Docteur',
          },
          data: {
            doctorId: doctor.id,
            branchId: effectiveBranchId,
            clinicId: effectiveClinicId,
          },
        });
      }
    } catch (notifErr) {
      this.logger.warn(`Failed to notify doctor of schedule update: ${notifErr.message}`);
    }

    return result;
  }

  async remove(id: string): Promise<void> {
    // Fetch the record before deleting so we know who to reset
    const availability = await this.doctorAvailabilityRepository.findById(id);
    await this.doctorAvailabilityRepository.remove(id);

    // Auto-reinitialize appointment schedule for affected doctor
    await this.triggerScheduleReset(
      availability.doctorId,
      availability.clinicId,
      availability.branchId,
    );

    // Notify doctor via In-App and Email
    try {
      const doctor = await this.doctorRepository.findOne(availability.doctorId);
      if (doctor?.userId) {
        this.eventEmitter.emit('doctor.schedule.changed', {
          doctorId: doctor.id,
          recipientIds: [doctor.userId],
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: {
            doctorName: `${doctor.user?.firstName || ''} ${doctor.user?.lastName || ''}`.trim() || 'Docteur',
          },
          data: {
            doctorId: doctor.id,
            branchId: availability.branchId,
            clinicId: availability.clinicId,
          },
        });
      }
    } catch (notifErr) {
      this.logger.warn(`Failed to notify doctor of schedule deletion: ${notifErr.message}`);
    }
  }

  async getAvailability(
    doctorId: string,
    dto: QueryDoctorAvailabilityDto,
  ): Promise<{
    doctorId: string;
    startDateTime: string;
    endDateTime: string;
    branches: Array<{
      branch: {
        id: string;
        clinicId: string;
        address: string;
        isMainBranch: boolean;
      };
      intervals: Array<{ start: string; end: string }>;
    }>;
  }> {
    await this.doctorRepository.findOne(doctorId);

    const windowStart = this.parseDate(dto.startDateTime, 'start datetime');
    const windowEnd = this.parseDate(dto.endDateTime, 'end datetime');

    if (windowEnd <= windowStart) {
      throw new BadRequestException(
        'End datetime must be after start datetime',
      );
    }

    const assignments =
      await this.doctorClinicRepository.findAssignmentsForDoctor(doctorId);

    const branchAssignments = assignments.filter(
      (assignment) => assignment.clinicBranchId,
    );

    const branchAssignmentMap = new Map<string, DoctorClinicEntity>();
    branchAssignments.forEach((assignment) => {
      branchAssignmentMap.set(assignment.clinicBranchId as string, assignment);
    });

    const requestedBranchIds = this.resolveBranchScope(
      dto.branchIds,
      branchAssignmentMap,
    );

    const branches = await this.loadBranches(requestedBranchIds);

    const leavesByBranch = await this.loadLeaveIntervals(
      doctorId,
      windowStart,
      windowEnd,
      requestedBranchIds,
    );

    const appointmentIntervals = await this.loadAppointmentIntervals(
      doctorId,
      windowStart,
      windowEnd,
    );

    const scheduleCache = new Map<
      string,
      Map<number, DoctorAvailabilityEntity[]>
    >();

    const branchPayload = await Promise.all(
      requestedBranchIds.map(async (branchId) => {
        const assignment = branchAssignmentMap.get(branchId);
        if (!assignment) {
          throw new BadRequestException(
            'Doctor is not assigned to one of the requested branches',
          );
        }

        const clinicId = assignment.clinicId;
        let scheduleByDay = scheduleCache.get(clinicId);

        if (!scheduleByDay) {
          const schedules =
            await this.doctorAvailabilityRepository.findSchedulesForDoctor(
              doctorId,
              clinicId,
            );

          scheduleByDay = this.groupSchedulesByDay(schedules);
          scheduleCache.set(clinicId, scheduleByDay);
        }

        const baseIntervals = this.buildBaseIntervals(
          scheduleByDay,
          windowStart,
          windowEnd,
        );

        let branchIntervals = this.subtractIntervals(
          baseIntervals,
          leavesByBranch.get(branchId) ?? [],
        );

        branchIntervals = this.subtractIntervals(
          branchIntervals,
          appointmentIntervals,
        );

        const availability = this.normalizeIntervals(branchIntervals).map(
          (interval) => ({
            start: interval.start.toISOString(),
            end: interval.end.toISOString(),
          }),
        );

        const branchEntity = branches.get(branchId) as ClinicBranchEntity;

        return {
          branch: {
            id: branchEntity.id,
            clinicId: branchEntity.clinicId,
            address: branchEntity.address,
            isMainBranch: branchEntity.isMainBranch,
          },
          intervals: availability,
        };
      }),
    );

    return {
      doctorId,
      startDateTime: windowStart.toISOString(),
      endDateTime: windowEnd.toISOString(),
      branches: branchPayload,
    };
  }

  private parseDate(value: string, label: string): Date {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.valueOf())) {
      throw new BadRequestException(`Invalid ${label}`);
    }
    return parsed;
  }

  private resolveRequestedDays(dto: CreateDoctorAvailabilityDto): number[] {
    const candidateDays = dto.selectedDays?.length
      ? dto.selectedDays
      : [dto.dayOfWeek];

    const uniqueDays = [
      ...new Set(
        candidateDays.filter((day) => day !== undefined && day !== null),
      ),
    ];

    if (!uniqueDays.length) {
      throw new BadRequestException(
        'At least one day must be selected for doctor availability',
      );
    }

    uniqueDays.forEach((day) => {
      if (!Number.isInteger(day) || day < 0 || day > 6) {
        throw new BadRequestException(
          'Selected days must be integers between 0 and 6',
        );
      }
    });

    return uniqueDays;
  }

  private resolveBranchScope(
    requestedBranchIds: string[] | undefined,
    branchAssignmentMap: Map<string, DoctorClinicEntity>,
  ): string[] {
    const availableBranchIds = [...branchAssignmentMap.keys()];

    if ((requestedBranchIds ?? []).length === 0) {
      if (!availableBranchIds.length) {
        throw new BadRequestException(
          'Doctor is not assigned to any clinic branches',
        );
      }
      return availableBranchIds;
    }

    const uniqueRequested = [...new Set(requestedBranchIds)];

    uniqueRequested.forEach((branchId) => {
      if (!branchAssignmentMap.has(branchId)) {
        throw new BadRequestException(
          'Doctor is not assigned to one of the requested branches',
        );
      }
    });

    return uniqueRequested;
  }

  private async loadBranches(
    branchIds: string[],
  ): Promise<Map<string, ClinicBranchEntity>> {
    const branches = await this.clinicBranchRepository.findByIds(branchIds);

    const branchMap = new Map<string, ClinicBranchEntity>();
    branches.forEach((branch) => branchMap.set(branch.id, branch));

    branchIds.forEach((branchId) => {
      if (!branchMap.has(branchId)) {
        throw new NotFoundException('Clinic branch not found');
      }
    });

    return branchMap;
  }

  private async loadLeaveIntervals(
    doctorId: string,
    windowStart: Date,
    windowEnd: Date,
    branchIds: string[],
  ): Promise<Map<string, TimeInterval[]>> {
    const leaves =
      await this.doctorLeaveRepository.findLeavesWithBranchesInRange(
        doctorId,
        windowStart,
        windowEnd,
        [leave_request_status.APPROVED],
      );

    const branchSet = new Set(branchIds);
    const result = new Map<string, TimeInterval[]>();

    leaves.forEach((leave) => {
      const leaveStart = this.startOfDay(leave.startDate);
      const leaveEnd = this.endOfDay(leave.endDate);

      const interval = this.clampInterval(
        { start: leaveStart, end: leaveEnd },
        windowStart,
        windowEnd,
      );

      if (!interval) {
        return;
      }

      (leave.branches ?? []).forEach((link) => {
        if (!branchSet.has(link.clinicBranchId)) {
          return;
        }

        const list = result.get(link.clinicBranchId) ?? [];
        list.push(interval);
        result.set(link.clinicBranchId, list);
      });
    });

    return result;
  }

  private async loadAppointmentIntervals(
    doctorId: string,
    windowStart: Date,
    windowEnd: Date,
  ): Promise<TimeInterval[]> {
    const blockingStatuses: appointment_status[] = [
      appointment_status.PENDING,
      appointment_status.CONFIRMED,
      appointment_status.BOOKED,
      appointment_status.IN_PROGRESS,
    ];

    const appointments =
      await this.appointmentRepository.findDoctorAppointmentsWithSlotsInRange(
        doctorId,
        windowStart,
        windowEnd,
        blockingStatuses,
      );

    const intervals: TimeInterval[] = [];

    appointments.forEach((appointment) => {
      if (!appointment.slot) {
        return;
      }

      const interval = this.clampInterval(
        {
          start: new Date(appointment.slot.startTime),
          end: new Date(appointment.slot.endTime),
        },
        windowStart,
        windowEnd,
      );

      if (interval) {
        intervals.push(interval);
      }
    });

    return this.normalizeIntervals(intervals);
  }

  private groupSchedulesByDay(
    schedules: DoctorAvailabilityEntity[],
  ): Map<number, DoctorAvailabilityEntity[]> {
    const dayMap = new Map<number, DoctorAvailabilityEntity[]>();

    schedules.forEach((entry) => {
      const bucket = dayMap.get(entry.dayOfWeek) ?? [];
      bucket.push(entry);
      dayMap.set(entry.dayOfWeek, bucket);
    });

    dayMap.forEach((bucket) =>
      bucket.sort((a, b) => a.startTime.localeCompare(b.startTime)),
    );

    return dayMap;
  }

  private buildBaseIntervals(
    scheduleByDay: Map<number, DoctorAvailabilityEntity[]>,
    windowStart: Date,
    windowEnd: Date,
  ): TimeInterval[] {
    const intervals: TimeInterval[] = [];
    const cursor = new Date(windowStart);
    cursor.setUTCHours(0, 0, 0, 0);

    const limit = new Date(windowEnd);
    limit.setUTCHours(23, 59, 59, 999);

    while (cursor <= limit) {
      const dayKey = cursor.getUTCDay();
      const schedules = scheduleByDay.get(dayKey) ?? [];

      schedules.forEach((schedule) => {
        if (!schedule.isAvailable) {
          return;
        }

        const segments = this.computeSegmentsForSchedule(
          cursor,
          schedule,
          windowStart,
          windowEnd,
        );

        intervals.push(...segments);
      });

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return this.normalizeIntervals(intervals);
  }

  private computeSegmentsForSchedule(
    day: Date,
    schedule: DoctorAvailabilityEntity,
    windowStart: Date,
    windowEnd: Date,
  ): TimeInterval[] {
    const workStart = this.combine(day, schedule.startTime);
    const workEnd = this.combine(day, schedule.endTime);

    const clamped = this.clampInterval(
      { start: workStart, end: workEnd },
      windowStart,
      windowEnd,
    );

    if (!clamped) {
      return [];
    }

    const segments: TimeInterval[] = [];
    const hasBreak = schedule.breakStartTime && schedule.breakEndTime;

    if (hasBreak) {
      const breakStart = this.combine(day, schedule.breakStartTime);
      const breakEnd = this.combine(day, schedule.breakEndTime);

      const effectiveBreak = this.clampInterval(
        { start: breakStart, end: breakEnd },
        clamped.start,
        clamped.end,
      );

      if (effectiveBreak) {
        if (clamped.start < effectiveBreak.start) {
          segments.push({ start: clamped.start, end: effectiveBreak.start });
        }

        if (effectiveBreak.end < clamped.end) {
          segments.push({ start: effectiveBreak.end, end: clamped.end });
        }

        return segments;
      }
    }

    segments.push(clamped);
    return segments;
  }

  private subtractIntervals(
    source: TimeInterval[],
    blockers: TimeInterval[],
  ): TimeInterval[] {
    let result = [...source];

    blockers.forEach((blocker) => {
      const updated: TimeInterval[] = [];

      result.forEach((interval) => {
        updated.push(...this.subtractInterval(interval, blocker));
      });

      result = updated;
    });

    return this.normalizeIntervals(result);
  }

  private subtractInterval(
    interval: TimeInterval,
    blocker: TimeInterval,
  ): TimeInterval[] {
    if (blocker.end <= interval.start || blocker.start >= interval.end) {
      return [interval];
    }

    const slices: TimeInterval[] = [];

    if (blocker.start > interval.start) {
      slices.push({
        start: interval.start,
        end: new Date(
          Math.min(blocker.start.getTime(), interval.end.getTime()),
        ),
      });
    }

    if (blocker.end < interval.end) {
      slices.push({
        start: new Date(
          Math.max(blocker.end.getTime(), interval.start.getTime()),
        ),
        end: interval.end,
      });
    }

    return slices;
  }

  private normalizeIntervals(intervals: TimeInterval[]): TimeInterval[] {
    const filtered = intervals
      .filter((interval) => interval.start < interval.end)
      .map((interval) => ({
        start: new Date(interval.start.getTime()),
        end: new Date(interval.end.getTime()),
      }))
      .sort((a, b) => a.start.getTime() - b.start.getTime());

    const merged: TimeInterval[] = [];

    filtered.forEach((interval) => {
      const previous = merged[merged.length - 1];

      if (!previous) {
        merged.push(interval);
        return;
      }

      if (interval.start.getTime() <= previous.end.getTime()) {
        if (interval.end.getTime() > previous.end.getTime()) {
          previous.end = interval.end;
        }
        return;
      }

      merged.push(interval);
    });

    return merged;
  }

  private clampInterval(
    interval: TimeInterval,
    windowStart: Date,
    windowEnd: Date,
  ): TimeInterval | null {
    const start = new Date(
      Math.max(interval.start.getTime(), windowStart.getTime()),
    );
    const end = new Date(Math.min(interval.end.getTime(), windowEnd.getTime()));

    if (start >= end) {
      return null;
    }

    return { start, end };
  }

  private startOfDay(date: Date): Date {
    const copy = new Date(date);
    copy.setUTCHours(0, 0, 0, 0);
    return copy;
  }

  private endOfDay(date: Date): Date {
    const copy = new Date(date);
    copy.setUTCHours(23, 59, 59, 999);
    return copy;
  }

  private combine(date: Date, time: string): Date {
    const [hours, minutes, seconds = '0'] = time.split(':');
    const combined = new Date(date);
    combined.setUTCHours(Number(hours), Number(minutes), Number(seconds), 0);
    return combined;
  }

  private validateTimeWindows(
    startTime?: string,
    endTime?: string,
    breakStart?: string,
    breakEnd?: string,
  ): void {
    if (startTime && endTime) {
      if (this.timeToMinutes(startTime) >= this.timeToMinutes(endTime)) {
        throw new BadRequestException('End time must be after start time');
      }
    }

    if (breakStart && breakEnd) {
      if (this.timeToMinutes(breakStart) >= this.timeToMinutes(breakEnd)) {
        throw new BadRequestException(
          'Break end time must be after break start time',
        );
      }
    }

    if (startTime && breakStart) {
      if (this.timeToMinutes(breakStart) <= this.timeToMinutes(startTime)) {
        throw new BadRequestException('Break must start after work start time');
      }
    }

    if (endTime && breakEnd) {
      if (this.timeToMinutes(breakEnd) >= this.timeToMinutes(endTime)) {
        throw new BadRequestException('Break must end before work end time');
      }
    }
  }

  private timeToMinutes(value: string): number {
    const [hours, minutes] = value.split(':');
    return Number(hours) * 60 + Number(minutes ?? '0');
  }

  private normalizeHour(value?: string): string | undefined {
    if (!value) {
      return undefined;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }

    const [hoursRaw, minutesRaw = '00'] = trimmed.split(':');
    const hours = Number(hoursRaw);
    const minutes = Number(minutesRaw);

    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
      throw new BadRequestException('Time values must be numeric');
    }

    if (hours < 0 || hours > 23) {
      throw new BadRequestException('Hour must be between 00 and 23');
    }

    if (minutes < 0 || minutes > 59) {
      throw new BadRequestException('Minutes must be between 00 and 59');
    }

    return `${hours.toString().padStart(2, '0')}:${minutes
      .toString()
      .padStart(2, '0')}`;
  }

  private sanitizeSlotDuration(slotDuration?: any): string | undefined {
    if (slotDuration === undefined) {
      return undefined;
    }
    if (!slotDuration) {
      return '30 minutes';
    }
    if (typeof slotDuration === 'number') {
      return `${slotDuration > 0 ? slotDuration : 30} minutes`;
    }
    if (typeof slotDuration === 'object') {
      const hours = Number(slotDuration.hours || 0);
      const minutes = Number(slotDuration.minutes || 0);
      const total = hours * 60 + minutes;
      return `${total > 0 ? total : 30} minutes`;
    }
    const str = String(slotDuration).trim();
    if (str.includes('[object Object]')) {
      return '30 minutes';
    }
    if (str.includes(':')) {
      const parts = str.split(':');
      const h = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      const total = h * 60 + m;
      return `${total > 0 ? total : 30} minutes`;
    }
    const hourMatch = str.match(/(\d+)\s*(hour|hours|hr|hrs|h)/i);
    if (hourMatch) {
      return `${(parseInt(hourMatch[1], 10) || 0) * 60} minutes`;
    }
    const match = str.match(/\d+/);
    if (match) {
      return `${parseInt(match[0], 10) || 30} minutes`;
    }
    return '30 minutes';
  }

  /**
   * Check for overlapping availability on given days.
   * Two time windows overlap when one starts before the other ends.
   */
  private async checkOverlapsForDays(
    doctorId: string,
    days: number[],
    startTime: string,
    endTime: string,
    branchId?: string,
    clinicId?: string,
    excludeId?: string,
  ): Promise<void> {
    const existing =
      await this.doctorAvailabilityRepository.findSchedulesForDoctor(
        doctorId,
        clinicId,
        branchId,
      );

    const newStartMin = this.timeToMinutes(startTime);
    const newEndMin = this.timeToMinutes(endTime);

    for (const day of days) {
      const sameDaySlots = existing.filter(
        (a) => a.dayOfWeek === day && (excludeId ? a.id !== excludeId : true),
      );

      for (const slot of sameDaySlots) {
        const existStart = this.timeToMinutes(slot.startTime);
        const existEnd = this.timeToMinutes(slot.endTime);

        // Overlap check: two intervals [a,b) and [c,d) overlap when a < d && c < b
        if (newStartMin < existEnd && existStart < newEndMin) {
          const dayNames = [
            'Sunday',
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
          ];
          throw new BadRequestException(
            `Overlapping availability already exists on ${dayNames[day]} (${slot.startTime} – ${slot.endTime}). ` +
              `Please choose a non-overlapping time window or edit the existing slot.`,
          );
        }
      }
    }
  }

  /**
   * Trigger schedule reset for a doctor after availability changes.
   * Silently logs errors instead of failing the main operation.
   */
  private async triggerScheduleReset(
    doctorId: string,
    clinicId?: string,
    branchId?: string,
  ): Promise<void> {
    if (!clinicId || !branchId) {
      this.logger.warn(
        `Cannot trigger schedule reset: missing clinicId or branchId for doctor ${doctorId}`,
      );
      return;
    }

    try {
      this.logger.log(
        `Triggering schedule reset after availability change for doctor=${doctorId}, branch=${branchId}`,
      );
      await this.scheduleResetService.execute(doctorId, clinicId, branchId);
      this.logger.log(`Schedule reset completed for doctor=${doctorId}`);
    } catch (err) {
      this.logger.error(
        `Schedule reset failed for doctor=${doctorId}: ${err?.message || err}`,
      );
    }
  }
}
