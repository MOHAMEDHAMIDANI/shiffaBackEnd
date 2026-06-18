import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrescriptionService } from '../prescription.service';

@Injectable()
export class PrescriptionExpiryScheduler {
  private readonly logger = new Logger(PrescriptionExpiryScheduler.name);

  constructor(private readonly prescriptionService: PrescriptionService) {}

  @OnEvent('cron.prescription.expiry')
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
      throw error;
    }
  }

  @OnEvent('cron.prescription.abandoned-drafts')
  async handleAbandonedDrafts(): Promise<void> {
    try {
      const count = await this.prescriptionService.cleanupAbandonedDrafts();
      if (count > 0) {
        this.logger.log(`Cancelled ${count} abandoned draft prescription(s)`);
      }
    } catch (error) {
      this.logger.error(
        `Failed to cleanup abandoned drafts: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }
}

