import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppointmentRepository } from '../repositories/appointment.repository';
import { RecurringAppointmentRepository } from '../repositories/recurringAppointment.repository';
import { Redis } from 'ioredis';
import { REDIS_CLIENTS } from 'src/redis/redis.module';

/**
 * Scheduled maintenance for recurring appointments
 * Ensures that new occurrences are generated before any existing occurrence
 * falls within 7 days of the current date (rolling buffer)
 */
@Injectable()
export class RecurringAppointmentScheduler {
  private readonly logger = new Logger(RecurringAppointmentScheduler.name);

  constructor(
    private readonly appointmentRepository: AppointmentRepository,
    @Inject(REDIS_CLIENTS.CACHE) private readonly redis: Redis,
  ) {}

  /**
   * Run every 6 hours to maintain recurring appointment buffer
   * This implements the 7-day lookahead logic:
   * - Check all active recurring appointments
   * - If any occurrence is within 7 days and we don't have enough future occurrences,
   *   enqueue generation for more occurrences
   */
  @Cron(CronExpression.EVERY_6_HOURS)
  async maintainRecurringAppointments() {
    // Distributed lock — prevents parallel runs across multiple instances
    const lockKey = 'recurring-appointment-cron-lock';
    const lockAcquired = await this.redis.set(
      lockKey,
      '1',
      'EX', 3600, // lock expires in 1 hour
      'NX',       // only set if key does not already exist
    );

    if (!lockAcquired) {
      this.logger.warn('Cron already running on another instance — skipping');
      return;
    }

    this.logger.log(
      'Starting recurring appointment maintenance (7-day lookahead)',
    );

    try {
      await this.appointmentRepository.maintainRecurringAppointments();
      this.logger.log('Recurring appointment maintenance completed');
    } catch (err) {
      this.logger.error(
        `Error during recurring appointment maintenance: ${err.message}`,
        err.stack,
      );
    }
  }
}
