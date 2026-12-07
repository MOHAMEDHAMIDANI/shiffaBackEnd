import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  Inject,
} from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { EventEmitter2 } from '@nestjs/event-emitter';

/**
 * Central pg-boss cron worker.
 *
 * Listens to all cron queue names registered by CentralCronScheduler
 * and dispatches EventEmitter2 events so each domain module can handle
 * its own logic without being imported here.
 *
 * This keeps the worker thin and avoids circular dependency hell.
 */
@Injectable()
export class CentralCronWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger(CentralCronWorker.name);

  constructor(
    @Inject('PG_BOSS') private readonly boss: PgBoss,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onApplicationBootstrap() {
    const cronJobs: Array<{ queue: string; event: string }> = [
      // Midnight
      { queue: 'cron-subscription-expiry', event: 'cron.subscription.expiry' },
      { queue: 'cron-prescription-expiry', event: 'cron.prescription.expiry' },
      {
        queue: 'cron-prescription-notify-expiry',
        event: 'cron.prescription.notify-expiry',
      },
      {
        queue: 'cron-queue-midnight-reset',
        event: 'cron.queue.midnight-reset',
      },

      // Early Morning
      { queue: 'cron-staff-leave-reset', event: 'cron.staff.leave-reset' },
      {
        queue: 'cron-health-article-freshness',
        event: 'cron.health-article.freshness',
      },
      {
        queue: 'cron-queue-morning-auto-open',
        event: 'cron.queue.morning-auto-open',
      },

      // Periodic
      {
        queue: 'cron-prescription-abandoned-drafts',
        event: 'cron.prescription.abandoned-drafts',
      },
      { queue: 'cron-permission-cleanup', event: 'cron.permission.cleanup' },
      { queue: 'cron-queue-noshow-expiry', event: 'cron.queue.noshow-expiry' },
      {
        queue: 'cron-queue-wait-time-recalc',
        event: 'cron.queue.wait-time-recalc',
      },
      {
        queue: 'cron-queue-schedule-auto-open',
        event: 'cron.queue.schedule-auto-open',
      },
      {
        queue: 'cron-community-request-expiry',
        event: 'cron.community-request.expiry',
      },
      {
        queue: 'cron-medication-dose-reminder',
        event: 'cron.medication.dose-reminder',
      },

      // Less Frequent
      {
        queue: 'cron-recurring-appointment-maintenance',
        event: 'cron.appointment.recurring-maintenance',
      },
      // Annual leave renewal — fires Jan 1st midnight
      {
        queue: 'cron-leave-annual-renewal',
        event: 'cron.leave.annual-renewal',
      },
      // Pharmacy — expired lots + expiry digest (XpertPharm plan step 02 §7)
      {
        queue: 'cron-pharmacy-expiry-scan',
        event: 'cron.pharmacy.expiry-scan',
      },
      // Pharmacy — patient requests past their answer / pickup time (plan step 08 §4)
      {
        queue: 'cron-pharmacy-rx-request-expiry',
        event: 'cron.pharmacy.rx-request-expiry',
      },
      // RIS — DICOM gateway liveness
      {
        queue: 'cron-dicom-agent-offline-check',
        event: 'cron.dicom-agent.offline-check',
      },
      // Pharmacy — SMS reminders for customer credit (plan step 13)
      {
        queue: 'cron-pharmacy-credit-reminders',
        event: 'cron.pharmacy.credit-reminders',
      },
      // Carnet de santé, guided programs, lab critical values
      { queue: 'cron-booklet-daily', event: 'cron.booklet.daily' },
      { queue: 'cron-programs-daily', event: 'cron.programs.daily' },
      { queue: 'cron-lab-critical-escalation', event: 'cron.lab.critical-escalation' },
      { queue: 'cron-schedule-reset-sweep', event: 'cron.schedule.reset-sweep' },
      { queue: 'cron-agenda-past-cleanup', event: 'cron.agenda.past-cleanup' },
    ];

    for (const { queue, event } of cronJobs) {
      // Explicitly create main queue to avoid strict-mode errors
      await this.boss.createQueue(queue);

      await this.boss.work(queue, async (jobs: any) => {
        const jobArray = Array.isArray(jobs) ? jobs : [jobs];
        for (const job of jobArray) {
          this.logger.debug(`[CRON] Executing ${queue}`);
          try {
            await this.eventEmitter.emitAsync(event, { jobId: job.id });
          } catch (err) {
            this.logger.error(
              `[CRON] ${queue} failed: ${err.message}`,
              err.stack,
            );
            throw err; // let pg-boss handle retry
          }
        }
      });

      // Observability: Capture dead-letter / permanently failed jobs
      await this.boss.createQueue(queue + '__state__failed');
      await this.boss.work(queue + '__state__failed', async (jobs: any) => {
        const jobArray = Array.isArray(jobs) ? jobs : [jobs];
        for (const job of jobArray) {
          this.logger.error(
            `[CRON DEAD-LETTER] ${queue} permanently failed: ${JSON.stringify(job.data?.error || 'Unknown error')}`,
            job,
          );
        }
      });
    }

    this.logger.log(`Registered ${cronJobs.length} pg-boss cron workers`);
  }
}
