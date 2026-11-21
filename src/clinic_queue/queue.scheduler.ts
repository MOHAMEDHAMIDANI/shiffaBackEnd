import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { QueueRepository } from './clinic_queue.repository';
import { ClinicQueueService } from './clinic_queue.service';
import { queue_session_status } from 'src/common/enum/all.enum';
import { EventPublisher } from 'src/events/event.publisher';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { DoctorQueueScheduleEntity } from './entity/doctor_queue_schedule.entity';

@Injectable()
export class QueueScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(QueueScheduler.name);

  constructor(
    private readonly queueRepo: QueueRepository,
    private readonly queueService: ClinicQueueService,
    private readonly eventPublisher: EventPublisher,
    @InjectRepository(DoctorAvailabilityEntity)
    private readonly availabilityRepo: Repository<DoctorAvailabilityEntity>,
  ) {}

  async onApplicationBootstrap() {
    this.logger.log('Queue scheduler bootstrap check...');
    await this.runMidnightReset();
  }

  /**
   * Midnight: Close all OPEN sessions for past dates
   */
  @OnEvent('cron.queue.midnight-reset')
  async handleMidnightReset() {
    await this.runMidnightReset();
  }

  private async runMidnightReset() {
    this.logger.log('Checking for past active sessions to close...');
    // Local date instead of UTC
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const today = `${year}-${month}-${day}`;

    try {
      const pastSessions = await this.queueRepo.findPastActiveSessions(today);
      let closedCount = 0;

      for (const session of pastSessions) {
        // Grace period: Skip sessions opened within the last 6 hours
        // This avoids closing sessions opened just before or after midnight
        const openedAt = session.openedAt || session.createdAt;
        const hoursSinceOpened =
          (now.getTime() - openedAt.getTime()) / (1000 * 60 * 60);

        if (hoursSinceOpened < 6) {
          this.logger.log(
            `Skipping auto-close for very new past session: ${session.id} from ${session.date} (opened ${hoursSinceOpened.toFixed(1)}h ago)`,
          );
          continue;
        }

        this.logger.log(
          `Auto-closing past active session: ${session.id} from ${session.date}`,
        );
        await this.queueService.closeQueue(session.id);
        closedCount++;
      }

      if (closedCount > 0) {
        this.logger.log(`Midnight reset: closed ${closedCount} past sessions`);
      } else {
        this.logger.log('No past active sessions need closing.');
      }
    } catch (error) {
      this.logger.error('Midnight reset failed:', error);
      // Don't rethrow — a fresh/empty database should not crash the app
    }
  }

  /**
   * Every 5 minutes: Mark CALLED tickets older than 10 minutes as NO_SHOW
   */
  @OnEvent('cron.queue.noshow-expiry')
  async handleNoShowExpiry() {
    const NO_SHOW_THRESHOLD_MINUTES = 10;

    try {
      // Local date instead of UTC
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const today = `${year}-${month}-${day}`;

      const openSessions = await this.queueRepo.findOpenSessionsForDate(today);

      let totalExpired = 0;
      for (const session of openSessions) {
        const expired = await this.queueRepo.bulkExpireNoShows(
          session.id,
          NO_SHOW_THRESHOLD_MINUTES,
        );
        if (expired > 0) {
          totalExpired += expired;
          await this.queueRepo.updateSession(session.id, {
            totalNoShow: session.totalNoShow + expired,
          });

          // Recalculate positions
          await this.queueRepo.recalculatePositions(session.id);

          await this.eventPublisher.publishQueue('queue:noShowsExpired', {
            sessionId: session.id,
            branchId: session.branchId,
            count: expired,
          });
        }
      }

      if (totalExpired > 0) {
        this.logger.log(
          `No-show expiry: marked ${totalExpired} tickets as NO_SHOW`,
        );
      }
    } catch (error) {
      this.logger.error('No-show expiry check failed:', error);
      throw error;
    }
  }

  /**
   * Every minute: Recalculate estimated wait times for all active sessions
   */
  @OnEvent('cron.queue.wait-time-recalc')
  async handleWaitTimeRecalculation() {
    try {
      // Local date instead of UTC
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const today = `${year}-${month}-${day}`;

      const openSessions = await this.queueRepo.findOpenSessionsForDate(today);

      for (const session of openSessions) {
        const waitingTickets = await this.queueRepo.getWaitingTickets(
          session.id,
        );
        const avgTime =
          session.avgServiceTimeMinutes > 0
            ? session.avgServiceTimeMinutes
            : 15;

        for (let i = 0; i < waitingTickets.length; i++) {
          const estimatedWait = Math.round(avgTime * (i + 1));
          if (waitingTickets[i].estimatedWaitMinutes !== estimatedWait) {
            await this.queueRepo.updateTicket(waitingTickets[i].id, {
              estimatedWaitMinutes: estimatedWait,
              positionInQueue: i + 1,
            });

            // Push position update to connected clients
            await this.eventPublisher.publishQueue('position:updated', {
              ticketId: waitingTickets[i].id,
              position: i + 1,
              estimatedWaitMinutes: estimatedWait,
              userId: waitingTickets[i].userId,
            });
          }
        }
      }
    } catch (error) {
      this.logger.error('Wait time recalculation failed:', error);
      throw error;
    }
  }

  /**
   * Formerly: opened every available doctor's queue at 7:00. Queues now open
   * at their own opening time (see syncQueuesWithHours), so nothing to do.
   */
  @OnEvent('cron.queue.morning-auto-open')
  async handleMorningAutoOpen() {
    /* handled every minute by handleScheduledAutoOpenClose */
  }

  /**
   * Every minute: open / pause / close queues with their hours — shared
   * queues follow the branch; doctors' queues follow the hours set with the
   * gear on the queue page, else their working hours, else the branch.
   */
  @OnEvent('cron.queue.schedule-auto-open')
  async handleScheduledAutoOpenClose() {
    try {
      const r = await this.queueService.syncQueuesWithHours();
      if (r.opened || r.paused || r.closed) {
        this.logger.log(`Queues with opening hours: ${r.opened} opened, ${r.paused} paused, ${r.closed} closed`);
      }
    } catch (error) {
      this.logger.error('Queue opening-hours sync failed:', error);
      throw error;
    }
  }
}
