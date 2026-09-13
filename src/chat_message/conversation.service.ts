import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ConversationType,
  ParticipantRole,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { ConversationEntity } from './entity/conversation.entity';
import { ConversationParticipantEntity } from './entity/conversation_participant.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { In } from 'typeorm';
import { PatientClinicEntity } from 'src/patient/entity/patient-clinic.entity';
import { PatientDoctorEntity } from 'src/patient/entity/patient-doctor.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

export interface ResolvedParticipant {
  id: string;
  conversationId: string;
  participantId: string;
  participantType: ParticipantType;
  role: string;
  isActive: boolean;
  joinedAt: Date;
  userName: string;
}

export interface ConversationWithMetadata extends ConversationEntity {
  unreadCount?: number;
  isPinned?: boolean;
  isMuted?: boolean;
  lastReadAt?: Date;
  canLeave?: boolean;
  participants?: ResolvedParticipant[];
}

@Injectable()
export class ConversationService {
  private readonly logger = new Logger(ConversationService.name);

  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(ConversationParticipantEntity)
    private readonly participantRepo: Repository<ConversationParticipantEntity>,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(PatientClinicEntity)
    private readonly patientClinicRepo: Repository<PatientClinicEntity>,
    @InjectRepository(PatientDoctorEntity)
    private readonly patientDoctorRepo: Repository<PatientDoctorEntity>,
    @InjectRepository(DoctorEntity)
    private readonly doctorRepo: Repository<DoctorEntity>,
  ) {}

  /**
   * Resolve participant UUIDs to user names by looking up the user table.
   */
  private async resolveParticipantNames(
    participants: ConversationParticipantEntity[],
  ): Promise<ResolvedParticipant[]> {
    if (!participants.length) return [];

    const userIds = [...new Set(participants.map((p) => p.participantId))];
    const users = await this.userRepo.find({
      where: { id: In(userIds) },
      select: ['id', 'firstName', 'lastName'],
    });
    const userMap = new Map(users.map((u) => [u.id, u]));
    return participants.map((p) => {
      const user = userMap.get(p.participantId);
      return {
        id: p.id,
        conversationId: p.conversationId,
        participantId: p.participantId,
        participantType: p.participantType,
        role: p.role,
        isActive: p.isActive,
        joinedAt: p.joinedAt,
        userName: user ? `${user.firstName} ${user.lastName}` : p.participantId,
      };
    });
  }

  async createClinicStaffChat(dto: {
    clinicId: string;
    createdBy: string;
    name?: string;
  }): Promise<ConversationEntity> {
    const { clinicId, createdBy, name } = dto;
    // Check if it already exists
    let conversation = await this.conversationRepo.findOne({
      where: { type: ConversationType.CLINIC_STAFF, clinicId },
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.CLINIC_STAFF,
      clinicId,
      name: name || 'Clinic Staff Chat',
      description: 'Official clinic staff communication',
      isGroup: true,
      isClinicStaffOnly: true,
      isPermanent: true,
      isPinnedByDefault: true,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    const savedConversation = await this.conversationRepo.save(conversation);

    // Add creator as participant
    try {
      await this.addParticipant({
        conversationId: savedConversation.id,
        participantId: createdBy,
        participantType: ParticipantType.CLINIC_MANAGER,
        role: ParticipantRole.OWNER,
        canLeave: false,
        isAutoAdded: false,
      });
    } catch (error) {
      console.error('Failed to add creator to clinic staff chat:', error);
    }

    return savedConversation;
  }

  async createBranchStaffChat(dto: {
    branchId: string;
    createdBy: string;
    name?: string;
  }): Promise<ConversationEntity> {
    const { branchId, createdBy, name } = dto;
    // Check if it already exists
    let conversation = await this.conversationRepo.findOne({
      where: { type: ConversationType.BRANCH_STAFF, branchId },
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.BRANCH_STAFF,
      branchId,
      name: name || 'Branch Staff Chat',
      description: 'Official branch staff communication',
      isGroup: true,
      isClinicStaffOnly: true,
      isPermanent: true,
      isPinnedByDefault: true,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    const savedConversation = await this.conversationRepo.save(conversation);

    // Automatically get clinic owner and add to branch chat
    try {
      const branch = await this.branchRepo.findOne({
        where: { id: branchId },
        relations: ['clinic', 'clinic.owner'],
      });

      if (branch?.clinic?.owner?.userId) {
        await this.addParticipant({
          conversationId: savedConversation.id,
          participantId: branch.clinic.owner.userId,
          participantType: ParticipantType.CLINIC_MANAGER,
          role: ParticipantRole.ADMIN,
          canLeave: false,
          isAutoAdded: true,
        });
      }
    } catch (error) {
      // Log error but don't fail the conversation creation
      console.error('Failed to add clinic owner to branch chat:', error);
    }

    return savedConversation;
  }

  async getOrCreatePatientDoctorConversation(
    patientId: string,
    doctorId: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    let conversation = await this.conversationRepo.findOne({
      where: {
        type: ConversationType.PATIENT_DOCTOR,
        patientId,
        doctorId,
      },
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.PATIENT_DOCTOR,
      patientId,
      doctorId,
      isGroup: false,
      isClinicStaffOnly: false,
      isPermanent: false,
      isPinnedByDefault: false,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    conversation = await this.conversationRepo.save(conversation);

    // ── Link patient with doctor/branch ─────────────
    try {
      // Find doctor's primary branch for linking context if not a group chat
      const doctor = await this.doctorRepo.findOne({
        where: { id: doctorId },
        select: ['id', 'primaryBranchId'],
      });

      if (doctor?.primaryBranchId) {
        // Link to branch
        const pcExisting = await this.patientClinicRepo.findOne({
          where: { patientId, branchId: doctor.primaryBranchId },
        });
        if (!pcExisting) {
          await this.patientClinicRepo.save(
            this.patientClinicRepo.create({
              patientId,
              branchId: doctor.primaryBranchId,
            }),
          );
        }

        // Link to doctor
        const pdExisting = await this.patientDoctorRepo.findOne({
          where: { patientId, doctorId, branchId: doctor.primaryBranchId },
        });
        if (!pdExisting) {
          await this.patientDoctorRepo.save(
            this.patientDoctorRepo.create({
              patientId,
              doctorId,
              branchId: doctor.primaryBranchId,
            }),
          );
        }
        this.logger.log(
          `Auto-linked patient ${patientId} ↔ doctor ${doctorId} at branch ${doctor.primaryBranchId}`,
        );
      }
    } catch (linkErr) {
      this.logger.warn(
        `Failed to auto-link chat participants: ${linkErr.message}`,
      );
    }

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: patientId,
      participantType: ParticipantType.PATIENT,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: doctorId,
      participantType: ParticipantType.DOCTOR,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    return conversation;
  }

  async addParticipant(params: {
    conversationId: string;
    participantId: string;
    participantType: ParticipantType;
    role?: ParticipantRole;
    canLeave?: boolean;
    isAutoAdded?: boolean;
  }): Promise<ConversationParticipantEntity> {
    const {
      conversationId,
      participantId,
      participantType,
      role = ParticipantRole.MEMBER,
      canLeave = true,
      isAutoAdded = false,
    } = params;

    const existing = await this.participantRepo.findOne({
      where: { conversationId, participantId, participantType },
    });

    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        existing.leftAt = null;
        return this.participantRepo.save(existing);
      }
      return existing;
    }

    const conversation = await this.conversationRepo.findOne({
      where: { id: conversationId },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }

    const participant = this.participantRepo.create({
      conversationId,
      participantId,
      participantType,
      role,
      canLeave,
      isAutoAdded,
      isPinned: conversation.isPinnedByDefault,
      notificationsEnabled: true,
    });

    const saved = await this.participantRepo.save(participant);

    await this.conversationRepo.increment(
      { id: conversationId },
      'participantCount',
      1,
    );

    return saved;
  }

  async addStaffToClinicChat(
    staffId: string,
    staffType: ParticipantType,
    clinicId: string,
  ) {
    const conversation = await this.conversationRepo.findOne({
      where: { type: ConversationType.CLINIC_STAFF, clinicId },
    });

    if (!conversation) {
      throw new NotFoundException('Clinic staff chat not found');
    }

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: staffId,
      participantType: staffType,
      canLeave: false,
      isAutoAdded: true,
    });
  }

  async addDoctorToClinicChat(doctorId: string, clinicId: string) {
    await this.addStaffToClinicChat(doctorId, ParticipantType.DOCTOR, clinicId);
  }

  async addStaffToBranchChat(
    staffId: string,
    staffType: ParticipantType,
    branchId: string,
  ) {
    const conversation = await this.conversationRepo.findOne({
      where: { type: ConversationType.BRANCH_STAFF, branchId },
    });

    if (!conversation) {
      throw new NotFoundException('Branch staff chat not found');
    }

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: staffId,
      participantType: staffType,
      canLeave: false,
      isAutoAdded: true,
    });
  }

  async getUserActiveConversationIds(userId: string): Promise<string[]> {
    const participants = await this.participantRepo.find({
      where: { participantId: userId, isActive: true },
      select: ['conversationId'],
    });
    return participants.map((p) => p.conversationId);
  }

  async getConversationParticipantIds(
    conversationId: string,
  ): Promise<string[]> {
    const participants = await this.participantRepo.find({
      where: { conversationId, isActive: true },
      select: ['participantId'],
    });
    return participants.map((p) => p.participantId);
  }

  async getUserConversations(
    userId: string,
    userType?: ParticipantType,
  ): Promise<ConversationWithMetadata[]> {
    const where: any = {
      participantId: userId,
      isActive: true,
    };
    if (userType) {
      where.participantType = userType;
    }

    const userParticipants = await this.participantRepo.find({
      where,
      relations: ['conversation'],
      order: { isPinned: 'DESC', pinnedOrder: 'ASC' },
    });

    if (!userParticipants.length) return [];

    // Fetch all participants for these conversations in a single query
    const conversationIds = userParticipants.map((p) => p.conversationId);
    const allParticipants = await this.participantRepo.find({
      where: { conversationId: In(conversationIds), isActive: true },
    });

    // Resolve participant names
    const resolved = await this.resolveParticipantNames(allParticipants);
    const participantsByConv = new Map<string, ResolvedParticipant[]>();
    for (const rp of resolved) {
      const list = participantsByConv.get(rp.conversationId) || [];
      list.push(rp);
      participantsByConv.set(rp.conversationId, list);
    }

    return userParticipants.map((p) => ({
      ...p.conversation,
      unreadCount: p.unreadCount,
      isPinned: p.isPinned,
      isMuted: p.isMuted,
      lastReadAt: p.lastReadAt,
      canLeave: p.canLeave,
      participants: participantsByConv.get(p.conversationId) || [],
    }));
  }

  async getConversation(
    conversationId: string,
  ): Promise<ConversationWithMetadata> {
    const conversation = await this.conversationRepo.findOne({
      where: { id: conversationId },
    });
    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }

    // Fetch and resolve participants
    const participants = await this.participantRepo.find({
      where: { conversationId, isActive: true },
    });
    const resolved = await this.resolveParticipantNames(participants);

    return {
      ...conversation,
      participants: resolved,
    } as ConversationWithMetadata;
  }

  async leaveConversation(
    conversationId: string,
    userId: string,
    userType: ParticipantType,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: {
        conversationId,
        participantId: userId,
        participantType: userType,
      },
      relations: ['conversation'],
    });

    if (!participant) {
      throw new NotFoundException('Not a participant');
    }

    if (!participant.canLeave || participant.conversation.isPermanent) {
      throw new ForbiddenException('Cannot leave this conversation');
    }

    participant.isActive = false;
    participant.leftAt = new Date();
    await this.participantRepo.save(participant);

    await this.conversationRepo.decrement(
      { id: conversationId },
      'participantCount',
      1,
    );
  }

  async togglePin(
    conversationId: string,
    userId: string,
    userType: ParticipantType,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: {
        conversationId,
        participantId: userId,
        participantType: userType,
      },
    });

    if (!participant) {
      throw new NotFoundException('Not a participant');
    }

    participant.isPinned = !participant.isPinned;
    await this.participantRepo.save(participant);
  }

  async toggleMute(
    conversationId: string,
    userId: string,
    userType: ParticipantType,
    muteUntil?: Date,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: {
        conversationId,
        participantId: userId,
        participantType: userType,
      },
    });

    if (!participant) {
      throw new NotFoundException('Not a participant');
    }

    participant.isMuted = !participant.isMuted;
    participant.mutedUntil = muteUntil || null;
    await this.participantRepo.save(participant);
  }

  async ensurePatientDoctorPair(
    patientId: string,
    doctorId: string,
    createdBy: string,
  ) {
    if (!patientId || !doctorId) {
      throw new BadRequestException('patientId and doctorId are required');
    }

    const conversation = await this.getOrCreatePatientDoctorConversation(
      patientId,
      doctorId,
      createdBy,
    );

    // If the caller is a clinic manager (not the patient or doctor),
    // ensure they are also added as a participant so they can read/send messages.
    if (createdBy && createdBy !== patientId && createdBy !== doctorId) {
      try {
        const existingParticipant = await this.participantRepo.findOne({
          where: {
            conversationId: conversation.id,
            participantId: createdBy,
            isActive: true,
          },
        });

        if (!existingParticipant) {
          await this.addParticipant({
            conversationId: conversation.id,
            participantId: createdBy,
            participantType: ParticipantType.CLINIC_MANAGER,
            role: ParticipantRole.MEMBER,
            canLeave: true,
            isAutoAdded: true,
          });
          this.logger.log(
            `Auto-added clinic manager ${createdBy} as participant to patient-doctor conv ${conversation.id}`,
          );
        }
      } catch (e) {
        this.logger.warn(
          `Failed to auto-add clinic manager to patient-doctor conv: ${e.message}`,
        );
      }
    }

    return conversation;
  }

  async getOrCreateClinicDoctorConversation(
    clinicManagerId: string,
    doctorUserId: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    if (!clinicManagerId || !doctorUserId) {
      throw new BadRequestException(
        'clinicManagerId and doctorUserId are required',
      );
    }

    // Check for existing conversation
    let conversation = await this.conversationRepo.findOne({
      where: {
        type: ConversationType.CLINIC_DOCTOR,
        patientId: clinicManagerId, // reuse patientId column for clinic manager
        doctorId: doctorUserId,
      },
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.CLINIC_DOCTOR,
      patientId: clinicManagerId, // reuse patientId column for clinic manager
      doctorId: doctorUserId,
      isGroup: false,
      isClinicStaffOnly: false,
      isPermanent: false,
      isPinnedByDefault: false,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    conversation = await this.conversationRepo.save(conversation);

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: clinicManagerId,
      participantType: ParticipantType.CLINIC_MANAGER,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: doctorUserId,
      participantType: ParticipantType.DOCTOR,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    return conversation;
  }

  async getOrCreateClinicPatientConversation(
    clinicManagerId: string,
    patientUserId: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    if (!clinicManagerId || !patientUserId) {
      throw new BadRequestException(
        'clinicManagerId and patientUserId are required',
      );
    }

    let conversation = await this.conversationRepo.findOne({
      where: {
        type: ConversationType.CLINIC_PATIENT,
        patientId: clinicManagerId,
        doctorId: patientUserId,
      },
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.CLINIC_PATIENT,
      patientId: clinicManagerId,
      doctorId: patientUserId,
      isGroup: false,
      isClinicStaffOnly: false,
      isPermanent: false,
      isPinnedByDefault: false,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    conversation = await this.conversationRepo.save(conversation);

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: clinicManagerId,
      participantType: ParticipantType.CLINIC_MANAGER,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: patientUserId,
      participantType: ParticipantType.PATIENT,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    return conversation;
  }

  async getOrCreateClinicStaff1on1Conversation(
    clinicManagerId: string,
    staffUserId: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    if (!clinicManagerId || !staffUserId) {
      throw new BadRequestException(
        'clinicManagerId and staffUserId are required',
      );
    }

    let conversation = await this.conversationRepo.findOne({
      where: {
        type: ConversationType.CLINIC_STAFF,
        patientId: clinicManagerId,
        doctorId: staffUserId,
        isGroup: false,
      },
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.CLINIC_STAFF,
      patientId: clinicManagerId,
      doctorId: staffUserId,
      isGroup: false,
      isClinicStaffOnly: true,
      isPermanent: false,
      isPinnedByDefault: false,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    conversation = await this.conversationRepo.save(conversation);

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: clinicManagerId,
      participantType: ParticipantType.CLINIC_MANAGER,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: staffUserId,
      participantType: ParticipantType.NURSE,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });

    return conversation;
  }
}
