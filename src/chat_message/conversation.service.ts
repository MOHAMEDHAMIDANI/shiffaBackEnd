import {
  BadRequestException,
  ForbiddenException,
  Injectable,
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

export interface ConversationWithMetadata extends ConversationEntity {
  unreadCount?: number;
  isPinned?: boolean;
  isMuted?: boolean;
  lastReadAt?: Date;
  canLeave?: boolean;
}

@Injectable()
export class ConversationService {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(ConversationParticipantEntity)
    private readonly participantRepo: Repository<ConversationParticipantEntity>,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
  ) {}

  async createClinicStaffChat(
    clinicId: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    const existing = await this.conversationRepo.findOne({
      where: { type: ConversationType.CLINIC_STAFF, clinicId },
    });

    if (existing) {
      return existing;
    }

    const conversation = this.conversationRepo.create({
      type: ConversationType.CLINIC_STAFF,
      clinicId,
      name: 'Clinic Staff Chat',
      description: 'Official clinic staff communication',
      isGroup: true,
      isClinicStaffOnly: true,
      isPermanent: true,
      isPinnedByDefault: true,
      allowVoiceMessages: true,
      allowFileSharing: true,
      createdBy,
    });

    return this.conversationRepo.save(conversation);
  }

  async createBranchStaffChat(
    branchId: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    const existing = await this.conversationRepo.findOne({
      where: { type: ConversationType.BRANCH_STAFF, branchId },
    });

    if (existing) {
      return existing;
    }

    const conversation = this.conversationRepo.create({
      type: ConversationType.BRANCH_STAFF,
      branchId,
      name: 'Branch Staff Chat',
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

  async addStaffToClinicChat(staffId: string, staffType: ParticipantType, clinicId: string) {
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

  async getUserConversations(
    userId: string,
    userType: ParticipantType,
  ): Promise<ConversationWithMetadata[]> {
    const participants = await this.participantRepo.find({
      where: { participantId: userId, participantType: userType, isActive: true },
      relations: ['conversation'],
      order: { isPinned: 'DESC', pinnedOrder: 'ASC' },
    });

    return participants.map((p) => ({
      ...p.conversation,
      unreadCount: p.unreadCount,
      isPinned: p.isPinned,
      isMuted: p.isMuted,
      lastReadAt: p.lastReadAt,
      canLeave: p.canLeave,
    }));
  }

  async getConversation(conversationId: string): Promise<ConversationEntity> {
    const conversation = await this.conversationRepo.findOne({
      where: { id: conversationId },
    });
    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }
    return conversation;
  }

  async leaveConversation(
    conversationId: string,
    userId: string,
    userType: ParticipantType,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: { conversationId, participantId: userId, participantType: userType },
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
      where: { conversationId, participantId: userId, participantType: userType },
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
      where: { conversationId, participantId: userId, participantType: userType },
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

    return this.getOrCreatePatientDoctorConversation(patientId, doctorId, createdBy);
  }
}
