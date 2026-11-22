import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';
import {
  job_execution_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { SubscriptionRenewalService } from './subscription-renewal.service';

@Injectable()
export class SubscriptionCronService {
  private readonly logger = new Logger(SubscriptionCronService.name);

  constructor(
    private readonly lifecycleService: SubscriptionLifecycleService,
    private readonly renewalService: SubscriptionRenewalService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private async emitExpiryWarning(clinicId: string, daysLeft: number) {
    const recipientIds = await this.renewalService.ownerUserIds(clinicId);
    if (!recipientIds.length) return;
    const sub = await this.lifecycleService.getSubscription(clinicId);
    this.eventEmitter.emit(NOTIFICATION_EVENTS.SUBSCRIPTION_EXPIRY_WARNING, {
      eventName: NOTIFICATION_EVENTS.SUBSCRIPTION_EXPIRY_WARNING,
      clinicId,
      recipientIds,
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: { daysLeft, planName: sub?.plan?.name },
      data: { link: '/Subscription/Renew' },
    });
  }

  /**
   * Triggered by pg-boss cron at midnight every day.
   * - Moves ACTIVE subscriptions past endDate into GRACE or EXPIRED
   * - Sends warning notifications 30/7/1 days before expiry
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

      // 2. Warn owners 30, 7 and 1 day(s) before the paid period / trial ends
      let warnings = 0;
      for (const days of [30, 7, 1]) {
        const expiring =
          await this.lifecycleService.getExpiringSubscriptions(days);
        for (const sub of expiring) {
          await this.emitExpiryWarning(sub.clinicId, days);
          warnings++;
        }
      }

      await this.lifecycleService.logJobExecution(
        jobName,
        job_execution_status.SUCCESS,
        processed,
      );
      this.logger.log(
        `[${jobName}] Completed. Processed: ${processed}, Warnings sent: ${warnings}`,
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
