import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss, Job } from 'pg-boss';
import { RecurringGenerationService } from '../services/recurring-generation.service';

@Injectable()
export class RecurringGenerationWorker implements OnModuleInit {
  private readonly logger = new Logger(RecurringGenerationWorker.name);

  constructor(
    @InjectPgBoss() private readonly boss: PgBoss,
    private readonly recurringGenerationService: RecurringGenerationService,
  ) {}

  async onModuleInit() {
    try {
      const queues = [
        'appointment-generation',
        'generate-recurring-initial',
        'generate-availability-lookahead',
        'generate-recurring',
        'regenerate-recurring',
      ];
      for (const queue of queues) {
        await this.boss.createQueue(queue);
      }

      await this.boss.work(
        'generate-recurring-initial',
        async (
          jobs: Job<{
            recurringAppointmentId: string;
            count: number;
            firstSlotId?: string;
          }>[],
        ) => {
          for (const job of jobs) {
            await this.handleInitial(job);
          }
        },
      );

      await this.boss.work(
        'generate-recurring',
        async (jobs: Job<{ recurringPatternId: string; count: number }>[]) => {
          for (const job of jobs) {
            const { recurringPatternId, count } = job.data;
            await this.recurringGenerationService.generateFromPattern(
              recurringPatternId,
              count,
            );
          }
        },
      );

      await this.boss.work(
        'regenerate-recurring',
        async (jobs: Job<{ recurringAppointmentId: string }>[]) => {
          for (const job of jobs) {
            await this.recurringGenerationService.regenerateOccurrences(
              job.data.recurringAppointmentId,
              3,
            );
          }
        },
      );

      this.logger.log(
        'RecurringGenerationWorker listening on recurring queues',
      );
    } catch (err) {
      this.logger.error('Failed to start RecurringGenerationWorker', err);
    }
  }

  private async handleInitial(
    job: Job<{
      recurringAppointmentId: string;
      count: number;
      firstSlotId?: string;
    }>,
  ) {
    try {
      await this.recurringGenerationService.generateInitialOccurrences(
        job.data.recurringAppointmentId,
        job.data.count ?? 2,
        job.data.firstSlotId,
      );
    } catch (err) {
      this.logger.error(`generate-recurring-initial job ${job.id} failed`, err);
      throw err;
    }
  }
}
