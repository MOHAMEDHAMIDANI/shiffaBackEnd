import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ClinicJoinRequestRepository } from './clinic_join_request.repository';
import { CreateClinicJoinRequestDto } from './dto/create-clinic-join-request.dto';
import { RespondJoinRequestDto } from './dto/respond-join-request.dto';
import {
  ClinicJoinRequestEntity,
  JoinRequestStatus,
} from './entity/clinic_join_request.entity';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { DoctorBranchAssociationRepository } from 'src/doctor-branch-association/doctor_branch_association.repository';
import { UserRepository } from 'src/user/user.repository';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  notification_category,
  NotificationChannel,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { ConversationService } from 'src/chat_message/conversation.service';

@Injectable()
export class ClinicJoinRequestService {
  private readonly logger = new Logger(ClinicJoinRequestService.name);

  constructor(
    private readonly joinRequestRepository: ClinicJoinRequestRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly doctorBranchAssociationRepository: DoctorBranchAssociationRepository,
    private readonly userRepository: UserRepository,
    private readonly eventEmitter: EventEmitter2,
    private readonly conversationService: ConversationService,
  ) {}

  /**
   * Clinic Owner creates a join request for a doctor
   */
  async createRequest(
    dto: CreateClinicJoinRequestDto,
    requesterId: string,
  ): Promise<ClinicJoinRequestEntity> {
    // 1. Verify requester owns this facility: legacy clinic_owner row, or an active
    //    facility_ownership (labs, radiology centers, hospitals), also of the parent facility
    //    for an internal department.
    const clinicOwner = await this.clinicOwnerRepository.findByUserId(requesterId);
    let ownsClinic = !!clinicOwner?.clinics?.some((c) => c.id === dto.clinicId);
    if (!ownsClinic) {
      const [row] = await this.joinRequestRepository.query(
        `SELECT 1 FROM clinic c
           JOIN facility_ownership fo ON fo.is_active AND fo.user_id = $2
                                     AND fo.clinic_id IN (c.id, c.parent_clinic_id)
          WHERE c.id = $1 LIMIT 1`,
        [dto.clinicId, requesterId],
      );
      ownsClinic = !!row;
    }
    // A manager of the facility, or staff given "Doctors" (MANAGE_DOCTORS — or MANAGE_STAFF
    // from before the split), may link doctors too.
    if (!ownsClinic) {
      const [staff] = await this.joinRequestRepository.query(
        `SELECT 1 FROM clinic_staff cs
           LEFT JOIN clinic_role cr ON cr.id = cs.custom_role_id
          WHERE cs.user_id = $2 AND cs.clinic_id = $1 AND cs.status = 'ACTIVE'
            AND (cs.role::text = 'CLINIC_ADMIN'
                 OR cs.permissions::text[] && ARRAY['MANAGE_DOCTORS','MANAGE_STAFF']
                 OR COALESCE(cr.permissions::text[], '{}') && ARRAY['MANAGE_DOCTORS','MANAGE_STAFF'])
          LIMIT 1`,
        [dto.clinicId, requesterId],
      );
      ownsClinic = !!staff;
    }
    if (!ownsClinic) {
      throw new ForbiddenException('You do not manage the doctors of this facility');
    }

    // 2. Verify all branches belong to this clinic and check max doctors limit
    for (const branchId of dto.branchIds) {
      const branch = await this.clinicBranchRepository.findById(branchId);
      if (!branch || branch.clinicId !== dto.clinicId) {
        throw new BadRequestException(
          `Branch ${branchId} does not belong to this clinic`,
        );
      }

      // Check max doctors limit if set
      if (branch.maxDoctors !== null && branch.maxDoctors !== undefined) {
        const currentDoctorCount =
          await this.doctorBranchAssociationRepository.countActiveDoctorsByBranch(
            branchId,
          );
        if (currentDoctorCount >= branch.maxDoctors) {
          throw new BadRequestException(
            `Branch "${branch.address}" has reached its maximum doctor limit (${branch.maxDoctors})`,
          );
        }
      }
    }

    // 3. Check for existing pending request with overlapping branches
    const existingRequest =
      await this.joinRequestRepository.findExistingPendingRequest(
        dto.clinicId,
        dto.branchIds,
        dto.doctorCode,
      );
    if (existingRequest) {
      throw new BadRequestException(
        'A pending request already exists for this doctor with overlapping branches',
      );
    }

    // 4. Try to find the doctor by email or phone
    let doctorId: string | undefined;
    const user = await this.userRepository.findByEmailOrPhone(dto.doctorCode);
    if (user) {
      const doctor = await this.doctorRepository.findByUserId(user.id);
      if (doctor) {
        doctorId = doctor.id;
      }
    }

    // 5. Create the request
    const request = await this.joinRequestRepository.create(
      dto,
      requesterId,
      doctorId,
    );
    this.logger.log(
      `Join request created: ${request.id} for doctor code: ${dto.doctorCode}`,
    );

    // 6. Send notification if doctor exists
    if (doctorId && user) {
      this.eventEmitter.emit('clinic.join.requested', {
        eventName: 'clinic.join.requested',
        clinicId: dto.clinicId,
        requestId: request.id,
        recipientIds: [user.id],
        channels: [NotificationChannel.IN_APP],
        context: { clinicName: '' },
        data: { requestId: request.id, clinicId: dto.clinicId },
      });
    }

    return this.joinRequestRepository.findById(request.id);
  }

  /**
   * Get requests sent by clinic owner
   */
  async getSentRequests(
    requesterId: string,
    status?: JoinRequestStatus,
  ): Promise<ClinicJoinRequestEntity[]> {
    return this.joinRequestRepository.findByRequesterId(requesterId, status);
  }

  /**
   * Get requests received by doctor
   */
  async getReceivedRequests(
    userId: string,
    status?: JoinRequestStatus,
  ): Promise<ClinicJoinRequestEntity[]> {
    // Find doctor by user id
    const doctor = await this.doctorRepository.findByUserId(userId);
    if (!doctor) {
      throw new ForbiddenException(
        'Only doctors can view received join requests',
      );
    }

    // Get requests by doctor ID
    const requestsByDoctorId = await this.joinRequestRepository.findByDoctorId(
      doctor.id,
      status,
    );

    // Also get requests by doctor code (email/phone) that might not be linked yet
    const user = await this.userRepository.findOneById(userId);
    let requestsByCode: ClinicJoinRequestEntity[] = [];

    if (user?.email) {
      requestsByCode = await this.joinRequestRepository.findByDoctorCode(
        user.email,
        status,
      );
    }
    if (user?.phoneNumber) {
      const phoneRequests = await this.joinRequestRepository.findByDoctorCode(
        user.phoneNumber,
        status,
      );
      requestsByCode = [...requestsByCode, ...phoneRequests];
    }

    // Link any unlinked requests to this doctor
    for (const request of requestsByCode) {
      if (!request.doctorId) {
        await this.joinRequestRepository.linkDoctor(request.id, doctor.id);
      }
    }

    // Merge and deduplicate
    const allRequests = [...requestsByDoctorId, ...requestsByCode];
    const uniqueRequests = allRequests.filter(
      (request, index, self) =>
        index === self.findIndex((r) => r.id === request.id),
    );

    return uniqueRequests;
  }

  /**
   * Get a single request by ID
   */
  async getRequestById(
    id: string,
    userId: string,
  ): Promise<ClinicJoinRequestEntity> {
    const request = await this.joinRequestRepository.findByIdWithBranches(id);
    if (!request) {
      throw new NotFoundException('Join request not found');
    }

    // Check if user is either the requester or the doctor
    const doctor = await this.doctorRepository.findByUserId(userId);
    const isDoctor = doctor && request.doctorId === doctor.id;
    const isRequester = request.requestedById === userId;

    if (!isDoctor && !isRequester) {
      throw new ForbiddenException('You do not have access to this request');
    }

    return request;
  }

  /**
   * Doctor responds to a join request (approve or reject)
   */
  async respondToRequest(
    requestId: string,
    userId: string,
    dto: RespondJoinRequestDto,
  ): Promise<ClinicJoinRequestEntity> {
    const request =
      await this.joinRequestRepository.findByIdWithBranches(requestId);
    if (!request) {
      throw new NotFoundException('Join request not found');
    }

    // Verify the user is the doctor for this request
    const doctor = await this.doctorRepository.findByUserId(userId);
    if (!doctor) {
      throw new ForbiddenException('Only doctors can respond to join requests');
    }

    // Link request to doctor if not already linked
    if (!request.doctorId) {
      await this.joinRequestRepository.linkDoctor(requestId, doctor.id);
      request.doctorId = doctor.id;
    }

    if (request.doctorId !== doctor.id) {
      throw new ForbiddenException('This request is not for you');
    }

    if (request.status !== JoinRequestStatus.PENDING) {
      throw new BadRequestException(
        'This request has already been responded to',
      );
    }

    if (dto.approve) {
      // APPROVE: First verify all branches still have capacity
      for (const branchId of request.branchIds) {
        const branch = await this.clinicBranchRepository.findById(branchId);
        if (
          branch &&
          branch.maxDoctors !== null &&
          branch.maxDoctors !== undefined
        ) {
          const currentDoctorCount =
            await this.doctorBranchAssociationRepository.countActiveDoctorsByBranch(
              branchId,
            );
          // Check if doctor is already associated (won't count as new)
          const existingAssoc =
            await this.doctorBranchAssociationRepository.findByDoctorAndBranch(
              doctor.id,
              branchId,
            );
          if (!existingAssoc && currentDoctorCount >= branch.maxDoctors) {
            throw new BadRequestException(
              `Branch "${branch.address}" has reached its maximum doctor limit (${branch.maxDoctors}). Cannot approve request.`,
            );
          }
        }
      }

      // Create doctor-branch associations
      for (const branchId of request.branchIds) {
        // Check if association already exists (active or not: an old inactive link
        // is reactivated, a new row would break the doctor+branch unique key)
        const existingAssociation =
          await this.doctorBranchAssociationRepository.findAnyByDoctorAndBranch(
            doctor.id,
            branchId,
          );

        if (existingAssociation && existingAssociation.isActive === false) {
          await this.doctorBranchAssociationRepository.ensureActiveLink(doctor.id, branchId);
        } else if (!existingAssociation) {
          await this.doctorBranchAssociationRepository.create({
            doctorId: doctor.id,
            branchId,
            consultationFee: request.proposedFee,
            associationType: request.proposedAssociationType as any,
            isActive: true,
          });
          this.logger.log(
            `Created association: Doctor ${doctor.id} -> Branch ${branchId}`,
          );
        }
      }

      await this.joinRequestRepository.updateStatus(
        requestId,
        JoinRequestStatus.APPROVED,
      );

      // Add doctor to clinic and branch staff chats with fallback error handling
      await this.addDoctorToChatsWithFallback(doctor.userId, request.branchIds);

      // Notify clinic owner
      this.eventEmitter.emit('clinic.join.approved', {
        eventName: 'clinic.join.approved',
        clinicId: request.clinicId,
        requestId,
        recipientIds: [request.requestedById],
        channels: [NotificationChannel.IN_APP],
        context: { clinicName: '' },
        data: { requestId, doctorId: doctor.id },
      });
    } else {
      // REJECT
      await this.joinRequestRepository.updateStatus(
        requestId,
        JoinRequestStatus.REJECTED,
        dto.rejectionReason,
      );

      // Notify clinic owner
      this.eventEmitter.emit('clinic.join.rejected', {
        eventName: 'clinic.join.rejected',
        clinicId: request.clinicId,
        requestId,
        recipientIds: [request.requestedById],
        channels: [NotificationChannel.IN_APP],
        context: { clinicName: '', reason: dto.rejectionReason },
        data: { requestId },
      });
    }

    return this.joinRequestRepository.findById(requestId);
  }

  /**
   * Clinic owner cancels a pending request
   */
  async cancelRequest(requestId: string, userId: string): Promise<void> {
    const request = await this.joinRequestRepository.findById(requestId);
    if (!request) {
      throw new NotFoundException('Join request not found');
    }

    if (request.requestedById !== userId) {
      throw new ForbiddenException('You can only cancel your own requests');
    }

    if (request.status !== JoinRequestStatus.PENDING) {
      throw new BadRequestException('Only pending requests can be cancelled');
    }

    await this.joinRequestRepository.cancel(requestId);
    this.logger.log(`Join request cancelled: ${requestId}`);
  }

  /**
   * Link pending requests when a doctor registers/logs in
   * Call this from auth service after doctor login/registration
   */
  async linkPendingRequestsToDoctor(userId: string): Promise<number> {
    const user = await this.userRepository.findOneById(userId);
    const doctor = await this.doctorRepository.findByUserId(userId);

    if (!user || !doctor) {
      return 0;
    }

    let linkedCount = 0;

    if (user.email) {
      linkedCount +=
        await this.joinRequestRepository.linkPendingRequestsToDoctor(
          user.email,
          doctor.id,
        );
    }

    if (user.phoneNumber) {
      linkedCount +=
        await this.joinRequestRepository.linkPendingRequestsToDoctor(
          user.phoneNumber,
          doctor.id,
        );
    }

    if (linkedCount > 0) {
      this.logger.log(
        `Linked ${linkedCount} pending requests to doctor ${doctor.id}`,
      );
    }

    return linkedCount;
  }

  /**
   * Helper method to add doctor to clinic and branch staff chats with fallback error handling.
   * This method prioritizes successful approval over chat failures.
   */
  private async addDoctorToChatsWithFallback(
    doctorId: string,
    branchIds: string[],
  ): Promise<void> {
    if (!branchIds || branchIds.length === 0) {
      this.logger.warn('No branches provided for adding doctor to chats');
      return;
    }

    try {
      // Get clinic ID from first branch
      const firstBranch = await this.clinicBranchRepository.findById(
        branchIds[0],
      );
      if (!firstBranch) {
        this.logger.warn(
          `Branch ${branchIds[0]} not found when adding doctor to chats`,
        );
        return;
      }

      const clinicId = firstBranch.clinicId;

      // Add to clinic staff chat
      try {
        await this.conversationService.addDoctorToClinicChat(
          doctorId,
          clinicId,
        );
        this.logger.log(`✓ Doctor ${doctorId} added to clinic staff chat`);
      } catch (error) {
        this.logger.error(
          `Failed to add doctor to clinic chat: ${error.message}`,
        );
      }

      // Add to branch staff chats in parallel where possible
      const branchAddPromises = branchIds.map((branchId) =>
        this.conversationService
          .addStaffToBranchChat(doctorId, ParticipantType.DOCTOR, branchId)
          .then(() => {
            this.logger.log(
              `✓ Doctor ${doctorId} added to branch staff chat ${branchId}`,
            );
          })
          .catch((error) => {
            this.logger.error(
              `Failed to add doctor to branch ${branchId} chat: ${error.message}`,
            );
          }),
      );

      await Promise.all(branchAddPromises);
    } catch (error) {
      this.logger.error(
        `Failed to add doctor to chats: ${error.message}. Approval will proceed without chat access.`,
      );
    }
  }
}
