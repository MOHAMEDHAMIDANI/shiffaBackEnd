import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversationService } from './conversation.service';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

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

  constructor(
    private readonly conversationService: ConversationService,
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly assocRepo: Repository<DoctorBranchAssociationEntity>,
    @InjectRepository(ClinicEntity)
    private readonly clinicRepo: Repository<ClinicEntity>,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
  ) {}

  /**
   * Automatically adds a doctor to their assigned branch chats when created or updated.
   */
  @OnEvent('doctor.created')
  async onDoctorCreated(payload: { doctorId: string; ownerId: string }) {
    await this.handleDoctorAssignment(payload.doctorId);
  }

  @OnEvent('doctor.updated')
  async onDoctorUpdated(payload: { doctorId: string; ownerId: string }) {
    await this.handleDoctorAssignment(payload.doctorId);
  }

  private async handleDoctorAssignment(doctorId: string) {
    try {
      const associations = await this.assocRepo.find({
        where: { doctorId, isActive: true },
        relations: ['doctor', 'doctor.user'],
      });

      for (const assoc of associations) {
        if (assoc.branchId && assoc.doctor?.userId) {
          // Add to branch chat
          await this.addDoctorToBranchChatWithRetry(
            assoc.doctor.userId,
            assoc.branchId,
          );

          // NEW: Also add to the main clinic staff chat
          const branch = await this.branchRepo.findOne({
            where: { id: assoc.branchId },
            select: ['clinicId'],
          });

          if (branch?.clinicId) {
            await this.addDoctorToClinicChatWithRetry(
              assoc.doctor.userId,
              branch.clinicId,
            );
          }
        }
      }
    } catch (error) {
      this.logger.error(
        `Failed to sync branch chats for doctor ${doctorId}: ${error.message}`,
      );
    }
  }

  private async addDoctorToBranchChatWithRetry(
    userId: string,
    branchId: string,
    attempt = 1,
  ): Promise<void> {
    try {
      await this.conversationService.addStaffToBranchChat(
        userId,
        'DOCTOR' as any,
        branchId,
      );
      this.logger.log(`✓ Doctor ${userId} added to branch chat ${branchId}`);
    } catch (error) {
      if (attempt < this.MAX_RETRIES) {
        await this.delay(this.RETRY_DELAY_MS * attempt);
        return this.addDoctorToBranchChatWithRetry(
          userId,
          branchId,
          attempt + 1,
        );
      } else {
        this.logger.error(
          `Failed to add doctor ${userId} to branch chat ${branchId} after ${this.MAX_RETRIES} attempts`,
        );
      }
    }
  }

  private async addDoctorToClinicChatWithRetry(
    userId: string,
    clinicId: string,
    attempt = 1,
  ): Promise<void> {
    try {
      await this.conversationService.addDoctorToClinicChat(userId, clinicId);
      this.logger.log(
        `✓ Doctor ${userId} added to clinic staff chat ${clinicId}`,
      );
    } catch (error) {
      if (attempt < this.MAX_RETRIES) {
        await this.delay(this.RETRY_DELAY_MS * attempt);
        return this.addDoctorToClinicChatWithRetry(
          userId,
          clinicId,
          attempt + 1,
        );
      } else {
        this.logger.error(
          `Failed to add doctor ${userId} to clinic chat ${clinicId} after ${this.MAX_RETRIES} attempts`,
        );
      }
    }
  }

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
  /**
   * A clinic with ONE branch only gets the clinic group ("<clinic> (Équipe)");
   * a separate branch group would just duplicate it. Branch groups appear
   * once the clinic has two or more branches — for every branch.
   */
  @OnEvent('branch.created')
  async onBranchCreated(payload: {
    branchId: string;
    clinicId: string;
    clinicOwnerId: string;
  }) {
    const clinicId =
      payload.clinicId ||
      (await this.branchRepo.findOne({ where: { id: payload.branchId }, select: ['id', 'clinicId'] }))?.clinicId;
    if (!clinicId) return;
    const branches = await this.branchRepo.find({ where: { clinicId }, select: ['id'] });
    if (branches.length < 2) return;
    for (const b of branches) {
      await this.createBranchChatWithRetry(b.id, payload.clinicOwnerId);
    }
  }

  /** Keep group names in sync with the clinic / branch names. */
  @OnEvent('clinic.updated')
  async onClinicUpdated(payload: { clinicId: string }) {
    try {
      const clinic = await this.clinicRepo.findOne({ where: { id: payload.clinicId }, select: ['id', 'name'] });
      if (clinic?.name) await this.conversationService.renameClinicGroups(clinic.id, clinic.name);
    } catch (e: any) {
      this.logger.warn(`Could not rename chat groups of clinic ${payload.clinicId}: ${e.message}`);
    }
  }

  @OnEvent('branch.updated')
  async onBranchUpdated(payload: { clinicId: string }) {
    await this.onClinicUpdated(payload);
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

      // Fetch clinic name for custom display name
      const clinic = await this.clinicRepo.findOne({
        where: { id: clinicId },
        select: ['name'],
      });
      const chatName = clinic ? `${clinic.name} (Équipe)` : 'Clinic Staff Chat';

      await this.conversationService.createClinicStaffChat({
        clinicId,
        createdBy: clinicOwnerId,
        name: chatName,
      });
      this.logger.log(`✓ Clinic staff chat created for clinic ${clinicId}`);
    } catch (error) {
      if (attempt < this.MAX_RETRIES) {
        this.logger.warn(
          `Failed to create clinic chat for ${clinicId}, retrying in ${this.RETRY_DELAY_MS}ms...`,
          error?.message,
        );
        await this.delay(this.RETRY_DELAY_MS * attempt);
        return this.createClinicChatWithRetry(
          clinicId,
          clinicOwnerId,
          attempt + 1,
        );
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

      // Fetch branch and clinic details for custom display name
      const branch = await this.branchRepo.findOne({
        where: { id: branchId },
        relations: ['clinic'],
        select: {
          id: true,
          commune: true,
          clinic: {
            id: true,
            name: true,
          },
        },
      });

      let chatName = 'Branch Staff Chat';
      if (branch?.clinic?.name) {
        chatName = branch.commune
          ? `${branch.clinic.name} - ${branch.commune}`
          : `${branch.clinic.name} - Succursale`;
      }

      await this.conversationService.createBranchStaffChat({
        branchId,
        createdBy: clinicOwnerId,
        name: chatName,
      });
      this.logger.log(`✓ Branch staff chat created for branch ${branchId}`);
    } catch (error) {
      if (attempt < this.MAX_RETRIES) {
        this.logger.warn(
          `Failed to create branch chat for ${branchId}, retrying in ${this.RETRY_DELAY_MS}ms...`,
          error?.message,
        );
        await this.delay(this.RETRY_DELAY_MS * attempt);
        return this.createBranchChatWithRetry(
          branchId,
          clinicOwnerId,
          attempt + 1,
        );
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
