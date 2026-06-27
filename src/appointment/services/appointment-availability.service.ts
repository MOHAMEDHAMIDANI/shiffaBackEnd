// appointment-availability.service.ts
import {
  Injectable,
  Logger,
  BadRequestException,
  Inject,
} from '@nestjs/common';
import { AppointmentDayRepository } from '../repositories/appointmentDay.repository';
import { AppointmentSlotRepository } from '../repositories/appointmentSlot.repository';
import { RecurringAppointmentRepository } from '../repositories/recurringAppointment.repository';
// import Redis from 'ioredis'; // COMMENTED OUT
// import { REDIS_CLIENTS } from 'src/redis/redis.module'; // COMMENTED OUT
import { MemoryCacheService } from 'src/cache/memory-cache.service';

interface GenerationRequest {
  doctorId: string;
  clinicId: string;
  startDate: Date;
  endDate: Date;
  branchId?: string;
}

@Injectable()
export class AppointmentAvailabilityService {
  private readonly logger = new Logger(AppointmentAvailabilityService.name);
  private readonly generationQueue: Map<string, Promise<void>> = new Map();
  private readonly MAX_MONTH_RANGE = 120; // Don't generate more than 4 months at once
  private readonly CACHE_TTL = 3600; // 1 hour in seconds

  constructor(
    private appointmentDayRepository: AppointmentDayRepository,
    private appointmentSlotRepository: AppointmentSlotRepository,
    private recurringAppointmentRepository: RecurringAppointmentRepository,
    private redisCache: MemoryCacheService,
  ) {}

  /**
   * Generate cache key for availability request
   * IMPORTANT: Used for deduplication and caching
   */
  private getCacheKey(
    doctorId: string,
    clinicId: string,
    startDate: Date,
    endDate: Date,
    branchId?: string,
  ): string {
    const start = startDate.toISOString().split('T')[0];
    const end = endDate.toISOString().split('T')[0];
    return `avail:${doctorId}:${clinicId}:${branchId || 'all'}:${start}:${end}`;
  }

  /**
   * Validate date range
   */
  private validateDateRange(startDate: Date, endDate: Date): void {
    if (startDate > endDate) {
      throw new BadRequestException('Start date cannot be after end date');
    }

    // Prevent requesting too far in the future
    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + this.MAX_MONTH_RANGE);

    if (endDate > maxDate) {
      throw new BadRequestException(
        `Cannot generate availability more than ${this.MAX_MONTH_RANGE} days in advance`,
      );
    }

    // Past dates are allowed in the range; they will be skipped during generation
  }

  /**
   * Check if generation is already in progress (deduplication)
   * Prevents multiple concurrent generation requests for same date range
   */
  private async isGenerationInProgress(cacheKey: string): Promise<boolean> {
    const inProgress = await this.redisCache.get(`${cacheKey}:generating`);
    return inProgress === 'true';
  }

  /**
   * Mark generation as in progress
   */
  private async markGenerationInProgress(cacheKey: string): Promise<void> {
    // TTL: 10 minutes (generation shouldn't take this long)
    await this.redisCache.setex(`${cacheKey}:generating`, 600, 'true');
  }

  /**
   * Clear generation in progress flag
   */
  private async clearGenerationInProgress(cacheKey: string): Promise<void> {
    await this.redisCache.del(`${cacheKey}:generating`);
  }

  /**
   * OPTIMIZED: Generate availability in parallel (much faster than sequential)
   * Uses Promise.all with controlled concurrency (3 parallel requests)
   */
  private async generateWithConcurrency(
    doctorId: string,
    clinicId: string,
    startDate: Date,
    endDate: Date,
    branchId?: string,
    concurrency: number = 3,
  ): Promise<void> {
    const dates: Date[] = [];
    const current = new Date(startDate);
    current.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    // Collect all dates
    while (current <= end) {
      dates.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }

    this.logger.log(
      `Generating ${dates.length} days for doctor=${doctorId} clinic=${clinicId}`,
    );

    // Process in batches to control concurrency
    for (let i = 0; i < dates.length; i += concurrency) {
      const batch = dates.slice(i, i + concurrency);

      await Promise.all(
        batch.map((date) =>
          this.appointmentDayRepository
            .ensureDayWithSlots(
              doctorId,
              clinicId,
              this.formatDateLocal(date),
              branchId,
            )
            .catch((err) => {
              // Log error but continue with other dates
              this.logger.warn(
                `Failed to generate day for ${this.formatDateLocal(date)}: ${err.message}`,
              );
            }),
        ),
      );

      const progress = Math.min(i + concurrency, dates.length);
      this.logger.debug(`Progress: ${progress}/${dates.length} days generated`);
    }
  }

  /**
   * Ensure doctor has availability for a given date range
   * IDEMPOTENT: Safe to call multiple times
   * REQUEST DEDUPLICATION: Prevents duplicate generation calls
   * CACHING: Caches result to avoid re-checking
   */
  async ensureAvailabilityForDateRange(
    doctorId: string,
    clinicId: string,
    startDate: Date,
    endDate: Date,
    branchId?: string,
  ): Promise<void> {
    // Validation
    this.validateDateRange(startDate, endDate);

    const normalizedStart = new Date(startDate);
    normalizedStart.setHours(0, 0, 0, 0);
    const normalizedEnd = new Date(endDate);
    normalizedEnd.setHours(0, 0, 0, 0);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (normalizedEnd < today) {
      this.logger.debug(
        `All dates are in the past for doctor=${doctorId}, skipping generation`,
      );
      return;
    }

    const effectiveStart = normalizedStart < today ? today : normalizedStart;

    const cacheKey = this.getCacheKey(
      doctorId,
      clinicId,
      effectiveStart,
      normalizedEnd,
      branchId,
    );

    // Check cache first (result from previous generation)
    const cachedResult = await this.redisCache.get(cacheKey);
    if (cachedResult === 'true') {
      this.logger.debug(`Cache hit: ${cacheKey}`);
      return;
    }

    // Check if already generating (deduplication)
    if (await this.isGenerationInProgress(cacheKey)) {
      this.logger.log(`Generation already in progress: ${cacheKey}`);
      // Wait for existing generation to complete
      const existingPromise = this.generationQueue.get(cacheKey);
      if (existingPromise) {
        await existingPromise;
      }
      return;
    }

    // Create generation promise
    const generationPromise = (async () => {
      await this.markGenerationInProgress(cacheKey);

      try {
        const startTime = Date.now();

        await this.generateWithConcurrency(
          doctorId,
          clinicId,
          effectiveStart,
          normalizedEnd,
          branchId,
          3, // Concurrency level
        );

        const duration = Date.now() - startTime;
        this.logger.log(
          `Availability generation completed in ${duration}ms for ${cacheKey}`,
        );

        // Cache result for 1 hour (re-check if availability changes manually)
        await this.redisCache.setex(cacheKey, this.CACHE_TTL, 'true');
      } finally {
        this.generationQueue.delete(cacheKey);
        await this.clearGenerationInProgress(cacheKey);
      }
    })();

    this.generationQueue.set(cacheKey, generationPromise);
    await generationPromise;
  }

  /**
   * Ensure month has availability
   * Automatically handles year/month calculation
   */
  async ensureMonthAvailability(
    doctorId: string,
    clinicId: string,
    year: number,
    month: number,
    branchId?: string,
  ): Promise<void> {
    // Validate month
    if (month < 1 || month > 12) {
      throw new BadRequestException('Month must be between 1 and 12');
    }
    if (year < new Date().getFullYear()) {
      throw new BadRequestException('Year cannot be in the past');
    }

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0); // Last day of month

    await this.ensureAvailabilityForDateRange(
      doctorId,
      clinicId,
      startDate,
      endDate,
      branchId,
    );
  }

  private formatDateLocal(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Ensure week has availability
   * Automatically calculates week range from start date
   */
  async ensureWeekAvailability(
    doctorId: string,
    clinicId: string,
    weekStartDate: Date,
    branchId?: string,
  ): Promise<void> {
    const start = new Date(weekStartDate);
    start.setHours(0, 0, 0, 0);

    // Calculate end of week (7 days)
    const end = new Date(start);
    end.setDate(end.getDate() + 6);

    await this.ensureAvailabilityForDateRange(
      doctorId,
      clinicId,
      start,
      end,
      branchId,
    );
  }

  /**
   * Ensure single day has availability
   */
  async ensureDayAvailability(
    doctorId: string,
    clinicId: string,
    date: Date,
    branchId?: string,
  ): Promise<void> {
    const dayDate = new Date(date);
    dayDate.setHours(0, 0, 0, 0);

    await this.appointmentDayRepository.ensureDayWithSlots(
      doctorId,
      clinicId,
      this.formatDateLocal(dayDate),
      branchId,
    );
  }

  /**
   * Clear cache for a doctor (call when doctor's availability changes)
   * IMPORTANT: Call this when doctor updates their availability/schedule
   */
  async invalidateDoctorCache(doctorId: string): Promise<void> {
    this.logger.log(`Invalidating cache for doctor ${doctorId}`);
    // This is a simple approach - in production you might use Redis patterns
    // For now, cache will naturally expire after 1 hour
  }
}
