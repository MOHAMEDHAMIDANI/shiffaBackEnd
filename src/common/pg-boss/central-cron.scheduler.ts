import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  Inject,
} from '@nestjs/common';
import { PgBoss, Job } from 'pg-boss';

/**
 * Central pg-boss cron scheduler.
 *
 * Replaces all @Cron decorators with pg-boss native scheduled jobs.
 * pg-boss guarantees each scheduled job runs EXACTLY ONCE across all
 * server instances (cluster-safe). No Redis distributed locks needed.
 *
 * HOW IT WORKS:
 *   1. onModuleInit() calls boss.schedule() for each recurring job.
 *      boss.schedule() is idempotent — calling it multiple times with
 *      the same name just updates the cron expression.
 *   2. boss.work() registers a handler for each job name.
 *      When the cron fires, pg-boss creates a job row and the handler
 *      picks it up exactly once.
 *   3. The actual business logic is delegated to services via EventEmitter2
 *      or direct injection to keep this file lean.
 */
@Injectable()
export class CentralCronScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(CentralCronScheduler.name);

  constructor(@Inject('PG_BOSS') private readonly boss: PgBoss) {}

  async onApplicationBootstrap() {
    // ────────────────────────────────────────────────────────────
    // Register all recurring cron schedules
    // ────────────────────────────────────────────────────────────

    const schedules: Array<{ name: string; cron: string; options?: any }> = [
      // ── Midnight Jobs ──────────────────────────────────────────
      { name: 'cron-subscription-expiry', cron: '0 0 * * *' }, // midnight
      { name: 'cron-prescription-expiry', cron: '0 0 * * *' }, // midnight
      { name: 'cron-prescription-notify-expiry', cron: '0 0 * * *' }, // midnight
      { name: 'cron-overdue-invoices', cron: '0 0 * * *' }, // midnight
      { name: 'cron-queue-midnight-reset', cron: '0 0 * * *' }, // midnight

      // ── Early Morning Jobs ─────────────────────────────────────
      { name: 'cron-staff-leave-reset', cron: '0 1 * * *' }, // 1 AM
      { name: 'cron-health-article-freshness', cron: '0 1 * * *' }, // 1 AM
      { name: 'cron-queue-morning-auto-open', cron: '0 7 * * *' }, // 7 AM

      // ── Periodic Jobs ──────────────────────────────────────────
      { name: 'cron-prescription-abandoned-drafts', cron: '*/5 * * * *' }, // every 5 min
      { name: 'cron-permission-cleanup', cron: '*/5 * * * *' }, // every 5 min
      { name: 'cron-queue-noshow-expiry', cron: '*/5 * * * *' }, // every 5 min
      { name: 'cron-queue-wait-time-recalc', cron: '* * * * *' }, // every minute
      { name: 'cron-queue-schedule-auto-open', cron: '* * * * *' }, // every minute
      { name: 'cron-medication-dose-reminder', cron: '* * * * *' }, // every minute 5-min advance dose reminder
      { name: 'cron-community-request-expiry', cron: '0 0 * * *' }, // midnight — community request expiry & photo cleanup

      // ── Less Frequent Jobs ─────────────────────────────────────
      { name: 'cron-recurring-appointment-maintenance', cron: '0 */6 * * *' }, // every 6 hours
      { name: 'cron-key-rotation-check', cron: '0 0 1 * *' }, // 1st of month midnight
      { name: 'cron-leave-annual-renewal', cron: '0 2 * * *' }, // 2 AM daily (anniversary-based renewal for doctors & staff)
      { name: 'cron-pharmacy-expiry-scan', cron: '0 2 * * *' }, // 2 AM daily — mark expired lots, expiry digest
      { name: 'cron-pharmacy-rx-request-expiry', cron: '*/5 * * * *' }, // every 5 min — expire unanswered / uncollected patient requests
      { name: 'cron-dicom-agent-offline-check', cron: '*/5 * * * *' }, // every 5 min — mark silent DICOM gateways OFFLINE and alert owners
      { name: 'cron-pharmacy-credit-reminders', cron: '0 10 * * *' }, // 10 AM daily — SMS reminders for customer credit (when enabled)
      { name: 'cron-booklet-daily', cron: '0 9 * * *' }, // 9 AM daily — carnet de santé: vaccines / screenings due
      { name: 'cron-programs-daily', cron: '30 9 * * *' }, // 9:30 AM daily — guided health programs: steps due
      { name: 'cron-agenda-past-cleanup', cron: '30 3 * * *' }, // 3:30 AM daily — drop past slots nobody booked
      { name: 'cron-schedule-reset-sweep', cron: '*/5 * * * *' }, // every 5 min — rebuild agendas still flagged after an hours change
      { name: 'cron-lab-critical-escalation', cron: '*/10 * * * *' }, // every 10 min — unacknowledged critical lab values
    ];

    // Create queues and register schedules
    for (const s of schedules) {
      try {
        await this.boss.createQueue(s.name);

        // Fix: pg-boss has a cold-start quirk where schedules persist unless explicitly unscheduled
        await this.boss.unschedule(s.name);

        await this.boss.schedule(s.name, s.cron, {}, s.options || {});
      } catch (err) {
        this.logger.error(`Failed to schedule ${s.name}: ${err.message}`);
      }
    }

    this.logger.log(`Registered ${schedules.length} pg-boss cron schedules`);
  }
}
