import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrescriptionService } from '../prescription.service';

export interface PrescriptionDraftRequestedEvent {
  queueTicketId: string;
  patientId: string;
  doctorId: string;
  clinicId: string;
  branchId: string;
}

@Injectable()
export class PrescriptionDraftListener {
  private readonly logger = new Logger(PrescriptionDraftListener.name);

  constructor(private readonly prescriptionService: PrescriptionService) {}

  @OnEvent('prescription.draft.requested')
  async handleDraftRequested(
    event: PrescriptionDraftRequestedEvent,
  ): Promise<void> {
    try {
      await this.prescriptionService.createDraftFromTicket(
        event.queueTicketId,
        { performedBy: event.doctorId },
      );
      this.logger.log(
        `Auto-created draft prescription for ticket ${event.queueTicketId}`,
      );
    } catch (error) {
      // Never crash the queue flow — log and move on
      this.logger.warn(
        `Failed to auto-create draft prescription for ticket ${event.queueTicketId}: ${error.message}`,
      );
    }
  }
}
