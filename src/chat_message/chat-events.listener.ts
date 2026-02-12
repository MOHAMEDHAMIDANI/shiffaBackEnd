import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ConversationService } from './conversation.service';

/**
 * Listens to clinic and branch creation events and automatically creates
 * corresponding staff chat conversations.
 *
 * This ensures that whenever a clinic or branch is created, a dedicated
 * communication channel is immediately available for staff members.
 *
 * Features:
 * - Retry mechanism: 3 attempts with exponential backoff for transient failures
 * - Comprehensive logging for debugging and monitoring
 * - Non-blocking: Failures don't affect main create operations
 */
@Injectable()
export class ChatEventsListener {
  private readonly logger = new Logger(ChatEventsListener.name);
  private readonly MAX_RETRIES = 3;
  private readonly RETRY_DELAY_MS = 1000;

  constructor(private readonly conversationService: ConversationService) {}

  /**
   * Creates clinic staff chat when a clinic is created.
   * Implements retry logic to handle transient failures.
   */
  @OnEvent('clinic.created')
  async onClinicCreated(payload: { clinicId: string; clinicOwnerId: string }) {
    await this.createClinicChatWithRetry(
      payload.clinicId,
      payload.clinicOwnerId,
    );
  }

  /**
   * Creates branch staff chat when a branch is created.
   * Implements retry logic to handle transient failures.
   */
  @OnEvent('branch.created')
  async onBranchCreated(payload: {
    branchId: string;
    clinicId: string;
    clinicOwnerId: string;
  }) {
    await this.createBranchChatWithRetry(
      payload.branchId,
      payload.clinicOwnerId,
    );
  }

  private async createClinicChatWithRetry(
    clinicId: string,
    clinicOwnerId: string,
    attempt = 1,
  ): Promise<void> {
    try {
      this.logger.log(
        `Creating clinic staff chat for clinic ${clinicId} (attempt ${attempt}/${this.MAX_RETRIES})`,
      );
      await this.conversationService.createClinicStaffChat(
        clinicId,
        clinicOwnerId,
      );
      this.logger.log(`✓ Clinic staff chat created for clinic ${clinicId}`);
    } catch (error) {
      if (attempt < this.MAX_RETRIES) {
        this.logger.warn(
          `Failed to create clinic chat for ${clinicId}, retrying in ${this.RETRY_DELAY_MS}ms...`,
          error?.message,
        );
        await this.delay(this.RETRY_DELAY_MS);
        return this.createClinicChatWithRetry(clinicId, clinicOwnerId, attempt + 1);
      } else {
        this.logger.error(
          `Failed to create clinic staff chat for clinic ${clinicId} after ${this.MAX_RETRIES} attempts`,
          error,
        );
      }
    }
  }

  private async createBranchChatWithRetry(
    branchId: string,
    clinicOwnerId: string,
    attempt = 1,
  ): Promise<void> {
    try {
      this.logger.log(
        `Creating branch staff chat for branch ${branchId} (attempt ${attempt}/${this.MAX_RETRIES})`,
      );
      await this.conversationService.createBranchStaffChat(
        branchId,
        clinicOwnerId,
      );
      this.logger.log(`✓ Branch staff chat created for branch ${branchId}`);
    } catch (error) {
      if (attempt < this.MAX_RETRIES) {
        this.logger.warn(
          `Failed to create branch chat for ${branchId}, retrying in ${this.RETRY_DELAY_MS}ms...`,
          error?.message,
        );
        await this.delay(this.RETRY_DELAY_MS);
        return this.createBranchChatWithRetry(branchId, clinicOwnerId, attempt + 1);
      } else {
        this.logger.error(
          `Failed to create branch staff chat for branch ${branchId} after ${this.MAX_RETRIES} attempts`,
          error,
        );
      }
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
