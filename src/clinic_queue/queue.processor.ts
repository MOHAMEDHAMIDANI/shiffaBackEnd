import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { QueueRepository } from './clinic_queue.repository';
import { EventPublisher } from 'src/events/event.publisher';

@Processor('queue-processing', {
  stalledInterval: 60000,
  maxStalledCount: 2,
  lockDuration: 60000,
  lockRenewTime: 30000,
})
export class QueueProcessor extends WorkerHost {
  private readonly logger = new Logger(QueueProcessor.name);

  constructor(
    private readonly queueRepo: QueueRepository,
    private readonly eventPublisher: EventPublisher,
  ) {
    super();
  }

  async process(job: Job<any>): Promise<any> {
    switch (job.name) {
      case 'recalculate-positions':
        return this.handleRecalculatePositions(job.data);
      case 'send-approaching-notification':
        return this.handleApproachingNotification(job.data);
      default:
        this.logger.warn(`Unknown job name: ${job.name}`);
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
        return; // Skip if ticket is no longer waiting
      }

      const position = await this.queueRepo.getQueuePosition(data.ticketId);

      if (position <= 2) {
        // TODO: replace with SMS
        // Patient is 1st or 2nd in line
        // await this.eventPublisher.publishQueue('queue:turnApproaching', {
        //   sessionId: data.sessionId,
        //   ticketId: data.ticketId,
        //   ticketDisplay: ticket.ticketDisplay,
        //   userId: data.userId,
        //   position,
        // });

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
