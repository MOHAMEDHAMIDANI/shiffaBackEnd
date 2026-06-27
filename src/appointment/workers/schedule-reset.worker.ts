import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss, Job } from 'pg-boss';
import { ScheduleResetService } from '../services/schedule-reset.service';

interface ScheduleResetJobData {
  doctorId: string;
  clinicId: string;
  branchId: string;
}

@Injectable()
export class ScheduleResetWorker implements OnModuleInit {
  private readonly logger = new Logger(ScheduleResetWorker.name);
  private readonly QUEUE_NAME = 'schedule-reset-job';

  constructor(
    @InjectPgBoss() private readonly boss: PgBoss,
    private readonly scheduleResetService: ScheduleResetService,
  ) {}

  async onModuleInit() {
    try {
      await this.boss.createQueue(this.QUEUE_NAME);
      await this.boss.work<ScheduleResetJobData>(
        this.QUEUE_NAME,
        async (jobs: Job<ScheduleResetJobData>[]) => {
          for (const job of jobs) {
            await this.handleJob(job);
          }
        },
      );
      this.logger.log(
        `ScheduleResetWorker listening on queue: ${this.QUEUE_NAME}`,
      );
    } catch (err) {
      this.logger.error(`Failed to start worker for ${this.QUEUE_NAME}`, err);
    }
  }

  private async handleJob(job: Job<ScheduleResetJobData>) {
    const { doctorId, clinicId, branchId } = job.data;
    this.logger.log(
      `[schedule-reset] Background job ${job.id} started — doctor=${doctorId}, branch=${branchId}`,
    );

    try {
      await this.scheduleResetService.execute(doctorId, clinicId, branchId);
      this.logger.log(`[schedule-reset] Background job ${job.id} completed`);
    } catch (err) {
      this.logger.error(
        `[schedule-reset] Background job ${job.id} failed`,
        err,
      );
      throw err;
    }
  }
}
