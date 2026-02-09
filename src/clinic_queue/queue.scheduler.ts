import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { QueueRepository } from './clinic_queue.repository';
import { queue_session_status } from 'src/common/enum/all.enum';
import { EventPublisher } from 'src/events/event.publisher';

@Injectable()
export class QueueScheduler {
  private readonly logger = new Logger(QueueScheduler.name);

  constructor(
    private readonly queueRepo: QueueRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  /**
   * Midnight: Close all OPEN sessions for past dates
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleMidnightReset() {
    this.logger.log('Running midnight queue reset...');
    const today = new Date().toISOString().split('T')[0];

    try {
      const pastSessions = await this.queueRepo.findPastOpenSessions(today);

      for (const session of pastSessions) {
        await this.queueRepo.updateSession(session.id, {
          status: queue_session_status.CLOSED,
          closedAt: new Date(),
        });

        await this.eventPublisher.publishQueue('queue:sessionClosed', {
          sessionId: session.id,
          branchId: session.branchId,
          reason: 'midnight_auto_close',
        });
      }

      this.logger.log(
        `Midnight reset: closed ${pastSessions.length} past sessions`,
      );
    } catch (error) {
      this.logger.error('Midnight reset failed:', error);
    }
  }

  /**
   * Every 5 minutes: Mark CALLED tickets older than 10 minutes as NO_SHOW
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleNoShowExpiry() {
    const NO_SHOW_THRESHOLD_MINUTES = 10;

    try {
      const today = new Date().toISOString().split('T')[0];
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
    }
  }

  /**
   * Every minute: Recalculate estimated wait times for all active sessions
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async handleWaitTimeRecalculation() {
    try {
      const today = new Date().toISOString().split('T')[0];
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
    }
  }
}
