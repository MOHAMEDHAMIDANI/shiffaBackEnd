import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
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
  @OnEvent('cron.appointment.recurring-maintenance')
  async maintainRecurringAppointments() {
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
      throw err;
    }
  }
}
