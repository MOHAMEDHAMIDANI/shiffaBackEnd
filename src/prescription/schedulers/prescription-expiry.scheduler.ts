import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrescriptionService } from '../prescription.service';

@Injectable()
export class PrescriptionExpiryScheduler {
  private readonly logger = new Logger(PrescriptionExpiryScheduler.name);

  constructor(private readonly prescriptionService: PrescriptionService) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleExpiredPrescriptions(): Promise<void> {
    this.logger.log('Checking for expired prescriptions...');
    try {
      const count = await this.prescriptionService.checkExpiredPrescriptions();
      if (count > 0) {
        this.logger.log(`Marked ${count} prescription(s) as expired`);
      }
    } catch (error) {
      this.logger.error(
        `Failed to process expired prescriptions: ${error.message}`,
        error.stack,
      );
    }
  }
}
