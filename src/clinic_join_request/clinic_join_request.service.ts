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
  NotificationChannel,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { ConversationService } from 'src/chat_message/conversation.service';
import { links } from 'src/notification/notification-links';
import { contactMatches, parseDoctorContact } from './doctor-contact';

const RESEND_COOLDOWN_MS = 10 * 60 * 1000;

const fullName = (u?: { firstName?: string; lastName?: string } | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim();

export interface JoinRequestView {
  id: string;
  status: JoinRequestStatus;
  message: string | null;
  proposedFee: number | null;
  rejectionReason: string | null;
  createdAt: Date;
  /** Last time the invitation was sent (or answered). */
  sentAt: Date;
  respondedAt: Date | null;
  clinic: { id: string; name: string; facilityType: string | null };
  branches: Array<{ id: string; name: string }>;
  invitedBy: string;
  doctor: { id: string; name: string; specialization: string | null } | null;
  /** E-mail or phone the owner typed (owner side only). */
  contact?: string;
}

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
   * The facility's doctors are managed by: its owner (legacy clinic_owner row, or an active
   * facility_ownership, also of the parent facility for an internal department), its manager,
   * or staff given "Doctors" (MANAGE_DOCTORS, or MANAGE_STAFF from before the split).
   */
  private async assertManagesDoctors(clinicId: string, userId: string): Promise<void> {
    const clinicOwner = await this.clinicOwnerRepository.findByUserId(userId);
    if (clinicOwner?.clinics?.some((c) => c.id === clinicId)) return;
    const [row] = await this.joinRequestRepository.query(
      `SELECT 1 FROM clinic c
         JOIN facility_ownership fo ON fo.is_active AND fo.user_id = $2
                                   AND fo.clinic_id IN (c.id, c.parent_clinic_id)
        WHERE c.id = $1
       UNION ALL
       SELECT 1 FROM clinic_staff cs
         LEFT JOIN clinic_role cr ON cr.id = cs.custom_role_id
        WHERE cs.user_id = $2 AND cs.clinic_id = $1 AND cs.status = 'ACTIVE'
          AND (cs.role::text = 'CLINIC_ADMIN'
               OR cs.permissions::text[] && ARRAY['MANAGE_DOCTORS','MANAGE_STAFF']
               OR COALESCE(cr.permissions::text[], '{}') && ARRAY['MANAGE_DOCTORS','MANAGE_STAFF'])
        LIMIT 1`,
      [clinicId, userId],
    );
    if (!row) throw new ForbiddenException('You do not manage the doctors of this facility');
  }

  /**
   * Clinic Owner creates a join request for a doctor who already has an account
   */
  async createRequest(
    dto: CreateClinicJoinRequestDto,
    requesterId: string,
  ): Promise<JoinRequestView> {
    // 1. Who may invite
    await this.assertManagesDoctors(dto.clinicId, requesterId);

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

    // 3. The doctor's account. Nobody found: say it, instead of a request nobody will ever see.
    const contact = parseDoctorContact(dto.doctorCode);
    const doctor = await this.joinRequestRepository.findDoctorByContact(contact);
    if (!doctor) {
      throw new BadRequestException({
        code: 'JOIN_DOCTOR_NOT_FOUND',
        message: 'No doctor on Shiffa uses this e-mail or phone number. Add them as a new doctor instead.',
      });
    }

    // 4. Already working in every chosen branch
    const branchLinks = await Promise.all(
      dto.branchIds.map((b) => this.doctorBranchAssociationRepository.findByDoctorAndBranch(doctor.doctorId, b)),
    );
    if (branchLinks.length && branchLinks.every(Boolean)) {
      throw new BadRequestException({
        code: 'JOIN_ALREADY_MEMBER',
        message: 'This doctor already works in this branch.',
      });
    }

    // 5. Already invited
    const existingRequest = await this.joinRequestRepository.findExistingPendingRequest(
      dto.clinicId,
      dto.branchIds,
      doctor.doctorId,
    );
    if (existingRequest) {
      throw new BadRequestException(
        'A pending request already exists for this doctor with overlapping branches',
      );
    }

    const request = await this.joinRequestRepository.create(
      { ...dto, doctorCode: contact.code },
      requesterId,
      doctor.doctorId,
    );
    this.logger.log(`Join request created: ${request.id} for doctor ${doctor.doctorId}`);

    const full = await this.joinRequestRepository.findById(request.id);
    this.notifyInvited(full);
    return this.toView(full);
  }

  /** Invitation to the doctor: in the app and by e-mail. */
  private notifyInvited(request: ClinicJoinRequestEntity) {
    if (!request?.doctor?.userId) return;
    this.eventEmitter.emit('clinic.join.requested', {
      eventName: 'clinic.join.requested',
      clinicId: request.clinicId,
      requestId: request.id,
      recipientIds: [request.doctor.userId],
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: { clinicName: request.clinic?.name ?? '' },
      data: { requestId: request.id, clinicId: request.clinicId, link: links.invitation(request.id) },
    });
  }

  /** The doctor's answer, to the person who invited them. */
  private notifyAnswered(request: ClinicJoinRequestEntity, approved: boolean) {
    const eventName = approved ? 'clinic.join.approved' : 'clinic.join.rejected';
    this.eventEmitter.emit(eventName, {
      eventName,
      clinicId: request.clinicId,
      requestId: request.id,
      recipientIds: [request.requestedById],
      channels: [NotificationChannel.IN_APP],
      context: {
        clinicName: request.clinic?.name ?? '',
        doctorName: fullName(request.doctor?.user),
        reason: request.rejectionReason ?? '',
      },
      data: {
        requestId: request.id,
        doctorId: request.doctorId,
        link: links.facilityDoctors((request.clinic as any)?.facilityType, approved ? 'active' : 'pending'),
      },
    });
  }

  /** Only what the screens show: never whole user records. */
  private toView(r: ClinicJoinRequestEntity): JoinRequestView {
    const wanted = new Set(r.branchIds ?? []);
    return {
      id: r.id,
      status: r.status,
      message: r.message ?? null,
      proposedFee: r.proposedFee ?? null,
      rejectionReason: r.rejectionReason ?? null,
      createdAt: r.createdAt,
      sentAt: r.updatedAt,
      respondedAt: r.respondedAt ?? null,
      clinic: { id: r.clinicId, name: r.clinic?.name ?? '', facilityType: (r.clinic as any)?.facilityType ?? null },
      branches: ((r.clinic as any)?.branches ?? [])
        .filter((b: any) => wanted.has(b.id))
        .map((b: any) => ({ id: b.id, name: b.name || b.address || '' })),
      invitedBy: fullName(r.requestedBy),
      doctor: r.doctor
        ? { id: r.doctor.id, name: fullName(r.doctor.user), specialization: r.doctor.specialization ?? null }
        : null,
      contact: r.doctorCode,
    };
  }

  /** Requests sent by a facility (whoever sent them), or by the caller when none is named. */
  async getSentRequests(
    requesterId: string,
    status?: JoinRequestStatus,
    clinicId?: string,
  ): Promise<JoinRequestView[]> {
    if (clinicId) await this.assertManagesDoctors(clinicId, requesterId);
    const rows = await this.joinRequestRepository.findSent(
      clinicId ? { clinicId } : { requestedById: requesterId },
      status,
    );
    return rows.map((r) => this.toView(r));
  }

  /** Invitations of the signed-in doctor. An account without a doctor profile has none. */
  async getReceivedRequests(userId: string, status?: JoinRequestStatus): Promise<JoinRequestView[]> {
    const doctor = await this.doctorRepository.findByUserId(userId);
    if (!doctor) return [];
    // Older requests made before the doctor had an account
    await this.linkPendingRequestsToDoctor(userId);
    const rows = await this.joinRequestRepository.findByDoctorId(doctor.id, status);
    return rows
      .filter((r) => r.status !== JoinRequestStatus.CANCELLED)
      .map((r) => ({ ...this.toView(r), contact: undefined }));
  }

  /** Sends the invitation again (pending only, not more than once every 10 minutes). */
  async resendRequest(requestId: string, userId: string): Promise<JoinRequestView> {
    const request = await this.joinRequestRepository.findById(requestId);
    if (!request) throw new NotFoundException('Join request not found');
    await this.assertManagesDoctors(request.clinicId, userId);
    if (request.status !== JoinRequestStatus.PENDING) {
      throw new BadRequestException('This request has already been responded to');
    }
    if (Date.now() - new Date(request.updatedAt).getTime() < RESEND_COOLDOWN_MS) {
      throw new BadRequestException({
        code: 'JOIN_RESEND_TOO_SOON',
        message: 'This invitation was just sent. Try again in a few minutes.',
      });
    }
    await this.joinRequestRepository.touch(requestId);
    this.notifyInvited(request);
    return this.toView(await this.joinRequestRepository.findById(requestId));
  }

  /**
   * Get a single request by ID
   */
  async getRequestById(
    id: string,
    userId: string,
  ): Promise<JoinRequestView> {
    const request = await this.joinRequestRepository.findById(id);
    if (!request) {
      throw new NotFoundException('Join request not found');
    }

    // The invited doctor, or someone who manages the doctors of the facility
    const doctor = await this.doctorRepository.findByUserId(userId);
    const isDoctor = !!doctor && request.doctorId === doctor.id;
    if (!isDoctor && request.requestedById !== userId) {
      await this.assertManagesDoctors(request.clinicId, userId);
    }
    return this.toView(request);
  }

  /**
   * Doctor responds to a join request (approve or reject)
   */
  async respondToRequest(
    requestId: string,
    userId: string,
    dto: RespondJoinRequestDto,
  ): Promise<JoinRequestView> {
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

    // Not linked to an account yet: only the doctor it was written to may answer
    if (!request.doctorId) {
      const user = await this.userRepository.findOneById(userId);
      if (!user || !contactMatches(request.doctorCode, user)) {
        throw new ForbiddenException('This request is not for you');
      }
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
    } else {
      // REJECT
      await this.joinRequestRepository.updateStatus(
        requestId,
        JoinRequestStatus.REJECTED,
        dto.rejectionReason,
      );
    }

    const answered = await this.joinRequestRepository.findById(requestId);
    this.notifyAnswered(answered, dto.approve);
    return this.toView(answered);
  }

  /**
   * Clinic owner cancels a pending request
   */
  async cancelRequest(requestId: string, userId: string): Promise<void> {
    const request = await this.joinRequestRepository.findById(requestId);
    if (!request) {
      throw new NotFoundException('Join request not found');
    }

    await this.assertManagesDoctors(request.clinicId, userId);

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

    const linkedCount = await this.joinRequestRepository.linkPendingRequestsToDoctor(
      parseDoctorContact(user.email),
      parseDoctorContact(user.phoneNumber),
      doctor.id,
    );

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
