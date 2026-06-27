import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { QueueRepository } from '../clinic_queue.repository';
import { EventPublisher } from 'src/events/event.publisher';
import { PgBoss } from 'pg-boss';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';

@Injectable()
export class QueueWorker implements OnModuleInit {
  private readonly logger = new Logger(QueueWorker.name);

  constructor(
    private readonly queueRepo: QueueRepository,
    private readonly eventPublisher: EventPublisher,
    @InjectPgBoss() private readonly boss: PgBoss,
  ) {}

  async onModuleInit() {
    this.logger.log('Registering pg-boss worker for queue-processing');
    await this.boss.work('queue-processing', async (jobs: any[]) => {
      for (const job of jobs) {
        await this.process(job);
      }
    });
  }

  private async process(job: {
    id: string;
    name: string;
    data: any;
  }): Promise<any> {
    const jobKey = job.name || (job.data && job.data.jobName);

    switch (jobKey) {
      case 'recalculate-positions':
        return this.handleRecalculatePositions(job.data);
      case 'send-approaching-notification':
        return this.handleApproachingNotification(job.data);
      default:
        this.logger.warn(`Unknown job name: ${jobKey}`);
    }
  }

  private async handleRecalculatePositions(data: { sessionId: string }) {
    try {
      await this.queueRepo.recalculatePositions(data.sessionId);
      this.logger.debug(`Positions recalculated for session ${data.sessionId}`);
    } catch (error) {
      this.logger.error(
        `Failed to recalculate positions for session ${data.sessionId}:`,
        error,
      );
      throw error;
    }
  }

  private async handleApproachingNotification(data: {
    ticketId: string;
    sessionId: string;
    userId?: string;
  }) {
    try {
      const ticket = await this.queueRepo.getTicket(data.ticketId);
      if (!ticket || ticket.status !== 'WAITING') {
        return;
      }

      const position = await this.queueRepo.getQueuePosition(data.ticketId);

      if (position <= 2) {
        // Log for now, implement notification logic if needed
        this.logger.debug(
          `Approaching notification sent for ticket ${ticket.ticketDisplay} (position: ${position})`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Failed to send approaching notification for ticket ${data.ticketId}:`,
        error,
      );
      throw error;
    }
  }
}
