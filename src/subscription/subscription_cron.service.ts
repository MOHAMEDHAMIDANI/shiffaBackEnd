import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';
import { job_execution_status } from 'src/common/enum/all.enum';

@Injectable()
export class SubscriptionCronService {
  private readonly logger = new Logger(SubscriptionCronService.name);

  constructor(
    private readonly lifecycleService: SubscriptionLifecycleService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Triggered by pg-boss cron at midnight every day.
   * - Moves ACTIVE subscriptions past endDate into GRACE or EXPIRED
   * - Sends warning notifications 7 days before expiry
   * - Logs execution result; captures failures to Sentry
   */
  @OnEvent('cron.subscription.expiry')
  async checkSubscriptionExpiry(): Promise<void> {
    const jobName = 'subscription.expiry.check';
    this.logger.log(`[${jobName}] Starting...`);

    try {
      // 1. Update expired subscriptions
      const processed =
        await this.lifecycleService.checkAndUpdateExpiredSubscriptions();

      // 2. Send 7-day expiry warning
      const expiringSoon =
        await this.lifecycleService.getExpiringSubscriptions(7);
      for (const sub of expiringSoon) {
        this.eventEmitter.emit('subscription.expiry_warning', {
          clinicId: sub.clinicId,
          endDate: sub.endDate,
          daysRemaining: 7,
        });
      }

      // 3. Send same-day expiry warning
      const expiringToday =
        await this.lifecycleService.getExpiringSubscriptions(0);
      for (const sub of expiringToday) {
        this.eventEmitter.emit('subscription.expiry_warning', {
          clinicId: sub.clinicId,
          endDate: sub.endDate,
          daysRemaining: 0,
        });
      }

      await this.lifecycleService.logJobExecution(
        jobName,
        job_execution_status.SUCCESS,
        processed,
      );
      this.logger.log(
        `[${jobName}] Completed. Processed: ${processed}, Warnings sent: ${expiringSoon.length + expiringToday.length}`,
      );
    } catch (error) {
      this.logger.error(`[${jobName}] Failed: ${error.message}`, error.stack);

      try {
        // Capture to Sentry if available
        const Sentry = await import('@sentry/node').catch(() => null);
        if (Sentry) {
          Sentry.captureException(error, { tags: { job: jobName } });
        }
      } catch (_) {}

      await this.lifecycleService.logJobExecution(
        jobName,
        job_execution_status.FAILED,
        0,
        error.message,
      );
      throw error;
    }
  }
}
