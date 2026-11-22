import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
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
import { MessageEntity } from './entity/message.entity';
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
  /** The role the current user holds in this conversation. */
  myParticipantType?: ParticipantType;
  /** Human context for the unified inbox (which clinic / which hat). */
  context?: {
    kind: 'PATIENT' | 'COLLEAGUE' | 'GROUP' | 'PHARMACY' | 'CLINIC';
    clinicId?: string | null;
    clinicName?: string | null;
    branchName?: string | null;
  };
  lastMessagePreview?: string | null;
  lastMessageType?: string | null;
  lastMessageSenderId?: string | null;
}

export type InboxScope = 'pro' | 'patient' | 'all';

/** Priority when a user holds several roles in one conversation. */
const TYPE_PRIORITY: ParticipantType[] = [
  ParticipantType.DOCTOR,
  ParticipantType.CLINIC_MANAGER,
  ParticipantType.BRANCH_MANAGER,
  ParticipantType.ADMIN,
  ParticipantType.NURSE,
  ParticipantType.PATIENT,
];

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
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    private readonly eventEmitter: EventEmitter2,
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
      where: { type: ConversationType.CLINIC_STAFF, clinicId, isGroup: true },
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

    let savedConversation: ConversationEntity;
    try {
      savedConversation = await this.conversationRepo.save(conversation);
    } catch (e) {
      // UQ_conversation_clinic_group: another request created it concurrently.
      const existing = await this.conversationRepo.findOne({
        where: { type: ConversationType.CLINIC_STAFF, clinicId, isGroup: true },
      });
      if (existing) return existing;
      throw e;
    }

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
      where: { type: ConversationType.BRANCH_STAFF, branchId, isGroup: true },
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

    let savedConversation: ConversationEntity;
    try {
      savedConversation = await this.conversationRepo.save(conversation);
    } catch (e) {
      const existing = await this.conversationRepo.findOne({
        where: { type: ConversationType.BRANCH_STAFF, branchId, isGroup: true },
      });
      if (existing) return existing;
      throw e;
    }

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
    opts: { pending?: boolean } = {},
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
      requestStatus: opts.pending ? 'PENDING' : 'ACTIVE',
      requestedBy: opts.pending ? patientId : null,
    } as Partial<ConversationEntity>);

    conversation = await this.conversationRepo.save(conversation);

    // A pending request does not link the patient to the doctor yet.
    if (!opts.pending) await this.linkChatPair(patientId, doctorId);

    await this.addParticipant({
      conversationId: conversation.id,
      participantId: patientId,
      participantType: ParticipantType.PATIENT,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    } as any);
    return this.finishPatientDoctorConversation(conversation, doctorId);
  }

  /** Links patient ↔ doctor (user ids → patient/doctor rows) at the doctor's main branch. */
  private async linkChatPair(patientId: string, doctorId: string): Promise<void> {
    // ── Link patient with doctor/branch ─────────────
    // patientId / doctorId here are USER ids (chat participants are users);
    // the clinical links need the patient and doctor ENTITY ids.
    try {
      const doctor = await this.doctorRepo.findOne({
        where: { userId: doctorId },
        select: ['id', 'primaryBranchId'],
      });
      const patientRows: { id: string }[] = await this.conversationRepo.manager.query(
        `SELECT id FROM patient WHERE user_id = $1 LIMIT 1`,
        [patientId],
      );
      const patientEntityId = patientRows?.[0]?.id;

      if (doctor?.primaryBranchId && patientEntityId) {
        const pcExisting = await this.patientClinicRepo.findOne({
          where: { patientId: patientEntityId, branchId: doctor.primaryBranchId },
        });
        if (!pcExisting) {
          await this.patientClinicRepo.save(
            this.patientClinicRepo.create({
              patientId: patientEntityId,
              branchId: doctor.primaryBranchId,
            }),
          );
        }

        const pdExisting = await this.patientDoctorRepo.findOne({
          where: { patientId: patientEntityId, doctorId: doctor.id },
        });
        if (!pdExisting) {
          await this.patientDoctorRepo.save(
            this.patientDoctorRepo.create({
              patientId: patientEntityId,
              doctorId: doctor.id,
              branchId: doctor.primaryBranchId,
            }),
          );
        }
        this.logger.log(
          `Auto-linked patient ${patientEntityId} ↔ doctor ${doctor.id} at branch ${doctor.primaryBranchId}`,
        );
      }
    } catch (linkErr) {
      this.logger.warn(
        `Failed to auto-link chat participants: ${linkErr.message}`,
      );
    }
  }

  private async finishPatientDoctorConversation(conversation: ConversationEntity, doctorId: string): Promise<ConversationEntity> {
    await this.addParticipant({
      conversationId: conversation.id,
      participantId: doctorId,
      participantType: ParticipantType.DOCTOR,
      role: ParticipantRole.MEMBER,
      canLeave: false,
    });
    return conversation;
  }

  // ── Patient → doctor chat requests ──────────────────────────────────

  /** The patient is already followed by this doctor (treating link or a visit). */
  async hasCareRelation(patientUserId: string, doctorUserId: string): Promise<boolean> {
    const rows = await this.conversationRepo.manager.query(
      `SELECT 1 FROM patient p
         JOIN patient_doctor pd ON pd.patient_id = p.id AND pd."isActive" = true
         JOIN doctor d ON d.id = pd.doctor_id
       WHERE p.user_id = $1 AND d.user_id = $2
       UNION ALL
       SELECT 1 FROM visit v
         JOIN patient p ON p.id = v.patient_id
         JOIN doctor d ON d.id = v.doctor_id
       WHERE p.user_id = $1 AND d.user_id = $2
       LIMIT 1`,
      [patientUserId, doctorUserId],
    );
    return rows.length > 0;
  }

  /**
   * A patient asks to chat with a doctor. Followed patients get an active
   * conversation straight away; others a PENDING request the doctor accepts.
   * A declined request can be sent again.
   */
  async requestPatientDoctorChat(patientUserId: string, doctorUserId: string): Promise<ConversationEntity> {
    const isDoctor = await this.doctorRepo.findOne({ where: { userId: doctorUserId }, select: ['id'] });
    if (!isDoctor) throw new BadRequestException('This person is not a doctor');
    const existing = await this.conversationRepo.findOne({
      where: { type: ConversationType.PATIENT_DOCTOR, patientId: patientUserId, doctorId: doctorUserId },
    });
    const followed = await this.hasCareRelation(patientUserId, doctorUserId);
    if (existing) {
      if (existing.requestStatus === 'DECLINED' && !followed) {
        await this.conversationRepo.update(existing.id, { requestStatus: 'PENDING', requestedBy: patientUserId, respondedAt: null } as any);
        return this.conversationRepo.findOne({ where: { id: existing.id } });
      }
      return existing;
    }
    return this.getOrCreatePatientDoctorConversation(patientUserId, doctorUserId, patientUserId, { pending: !followed });
  }

  /** Doctor accepts or declines a pending chat request. */
  async respondToChatRequest(conversationId: string, doctorUserId: string, accept: boolean): Promise<ConversationEntity> {
    const conv = await this.conversationRepo.findOne({ where: { id: conversationId } });
    if (!conv || conv.type !== ConversationType.PATIENT_DOCTOR) throw new NotFoundException('Conversation not found');
    if (conv.doctorId !== doctorUserId) throw new ForbiddenException('Only the doctor can answer this request');
    await this.conversationRepo.update(conv.id, {
      requestStatus: accept ? 'ACTIVE' : 'DECLINED',
      respondedAt: new Date(),
    } as any);
    if (accept) await this.linkChatPair(conv.patientId, conv.doctorId);
    this.eventEmitter.emit('chat.request.answered', {
      conversationId: conv.id,
      patientUserId: conv.patientId,
      doctorUserId: conv.doctorId,
      accepted: accept,
    });
    return this.conversationRepo.findOne({ where: { id: conv.id } });
  }

  /** The doctor wrote in a pending request (message service accepted it): link the pair. */
  @OnEvent('chat.request.accepted')
  async onRequestAcceptedByReply(payload: { conversationId: string }) {
    const conv = await this.conversationRepo.findOne({ where: { id: payload.conversationId } });
    if (conv?.type === ConversationType.PATIENT_DOCTOR) await this.linkChatPair(conv.patientId, conv.doctorId);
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

    // One row per user: a doctor who is also clinic owner is a single member.
    const existing = await this.participantRepo.findOne({
      where: { conversationId, participantId },
    });

    if (existing) {
      let dirty = false;
      if (!existing.isActive) {
        existing.isActive = true;
        existing.leftAt = null;
        dirty = true;
      }
      // Keep the most "professional" hat (DOCTOR > CLINIC_MANAGER > … > PATIENT).
      if (TYPE_PRIORITY.indexOf(participantType) < TYPE_PRIORITY.indexOf(existing.participantType)) {
        existing.participantType = participantType;
        dirty = true;
      }
      return dirty ? this.participantRepo.save(existing) : existing;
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
      where: { type: ConversationType.CLINIC_STAFF, clinicId, isGroup: true },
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
      where: { type: ConversationType.BRANCH_STAFF, branchId, isGroup: true },
    });

    // Single-branch clinics have no branch group (the clinic group covers it).
    if (!conversation) return;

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

  /** Map the legacy ?userType= to a scope (unified inbox). */
  scopeFromUserType(userType?: string): InboxScope {
    if (!userType) return 'all';
    return userType === ParticipantType.PATIENT ? 'patient' : 'pro';
  }

  /** Active membership of the user (throws if not a member). */
  async assertMember(conversationId: string, userId: string): Promise<ConversationParticipantEntity> {
    const p = await this.participantRepo.findOne({
      where: { conversationId, participantId: userId, isActive: true },
    });
    if (!p) throw new ForbiddenException('Not a participant of this conversation');
    return p;
  }

  async isMember(conversationId: string, userId: string): Promise<boolean> {
    const n = await this.participantRepo.count({
      where: { conversationId, participantId: userId, isActive: true },
    });
    return n > 0;
  }

  async unreadTotal(userId: string, scope: InboxScope = 'pro'): Promise<number> {
    const qb = this.participantRepo
      .createQueryBuilder('p')
      .select('COALESCE(SUM(p.unreadCount), 0)', 'n')
      .where('p.participantId = :userId AND p.isActive = true AND p.isMuted = false', { userId });
    if (scope === 'pro') qb.andWhere('p.participantType <> :pt', { pt: ParticipantType.PATIENT });
    if (scope === 'patient') qb.andWhere('p.participantType = :pt', { pt: ParticipantType.PATIENT });
    const row = await qb.getRawOne();
    return Number(row?.n ?? 0);
  }

  /** Last visible message of each conversation, as a short text preview. */
  private async lastMessagePreviews(conversationIds: string[]) {
    const map = new Map<string, { text: string; type: string; senderId: string }>();
    if (!conversationIds.length) return map;
    const rows: { id: string }[] = await this.conversationRepo.manager.query(
      `SELECT DISTINCT ON (conversation_id) id FROM message
       WHERE conversation_id = ANY($1) AND "isDeleted" = false
       ORDER BY conversation_id, "sentAt" DESC`,
      [conversationIds],
    );
    if (!rows.length) return map;
    // Load through the entity so encrypted columns are decrypted.
    const msgs: any[] = await this.messageRepo.find({ where: { id: In(rows.map((r) => r.id)) } });
    for (const m of msgs) {
      let text = '';
      if (m.isSystemMessage || m.messageType === 'SYSTEM') text = m.systemMessageData?.action ? `[${m.systemMessageData.action}]` : (m.content || '');
      else if (m.messageType === 'VOICE') text = '[VOICE]';
      else if (m.messageType === 'FILE' || m.attachments?.length) {
        const a = m.attachments?.[0];
        text = m.content && m.content !== '[File Attachment]' ? m.content : `[FILE] ${a?.fileName || ''}`.trim();
      } else text = m.content || '';
      map.set(m.conversationId, { text: String(text).slice(0, 140), type: m.messageType, senderId: m.senderId });
    }
    return map;
  }

  async getUserConversations(
    userId: string,
    scopeOrType?: InboxScope | ParticipantType,
  ): Promise<ConversationWithMetadata[]> {
    const scope: InboxScope =
      scopeOrType === 'pro' || scopeOrType === 'patient' || scopeOrType === 'all'
        ? scopeOrType
        : this.scopeFromUserType(scopeOrType);

    const qb = this.participantRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.conversation', 'conversation')
      .where('p.participantId = :userId AND p.isActive = true', { userId })
      .andWhere('(conversation.isArchived = false OR conversation.isArchived IS NULL)');
    if (scope === 'pro') qb.andWhere('p.participantType <> :pt', { pt: ParticipantType.PATIENT });
    if (scope === 'patient') qb.andWhere('p.participantType = :pt', { pt: ParticipantType.PATIENT });
    const userParticipants = await qb
      .orderBy('p.isPinned', 'DESC')
      .addOrderBy('conversation.lastMessageAt', 'DESC', 'NULLS LAST')
      .getMany();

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

    // Context labels: clinic / branch names for the "which hat" badge.
    const clinicIds = [...new Set(userParticipants.map((p) => p.conversation?.clinicId).filter(Boolean))];
    const branchIds = [...new Set(userParticipants.map((p) => p.conversation?.branchId).filter(Boolean))];
    const clinicNames = new Map<string, string>();
    const branchInfo = new Map<string, { name: string; clinicId: string; clinicName: string }>();
    if (clinicIds.length) {
      const rows: { id: string; name: string }[] = await this.conversationRepo.manager.query(
        `SELECT id, name FROM clinic WHERE id = ANY($1)`, [clinicIds],
      );
      rows.forEach((r) => clinicNames.set(r.id, r.name));
    }
    if (branchIds.length) {
      const rows: any[] = await this.conversationRepo.manager.query(
        `SELECT b.id, COALESCE(b.commune, 'Succursale') AS name, b.clinic_id, c.name AS clinic_name
         FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id WHERE b.id = ANY($1)`, [branchIds],
      );
      rows.forEach((r) => branchInfo.set(r.id, { name: r.name, clinicId: r.clinic_id, clinicName: r.clinic_name }));
    }
    const previews = await this.lastMessagePreviews(conversationIds);

    const kindOf = (c: ConversationEntity): NonNullable<ConversationWithMetadata['context']>['kind'] => {
      switch (c.type) {
        case ConversationType.CLINIC_STAFF:
        case ConversationType.BRANCH_STAFF:
          return c.isGroup ? 'GROUP' : 'COLLEAGUE';
        case ConversationType.STAFF_DIRECT:
        case ConversationType.CLINIC_DOCTOR:
        case ConversationType.DOCTOR_DOCTOR:
          return 'COLLEAGUE';
        case ConversationType.PHARMACY_DOCTOR:
        case ConversationType.PHARMACY_PATIENT:
          return 'PHARMACY';
        default:
          return 'PATIENT';
      }
    };

    return userParticipants.map((p) => {
      const c = p.conversation;
      const branch = c.branchId ? branchInfo.get(c.branchId) : undefined;
      const prev = previews.get(c.id);
      return {
        ...c,
        unreadCount: p.unreadCount,
        isPinned: p.isPinned,
        isMuted: p.isMuted,
        lastReadAt: p.lastReadAt,
        canLeave: p.canLeave,
        myParticipantType: p.participantType,
        participants: participantsByConv.get(p.conversationId) || [],
        context: {
          kind: kindOf(c),
          clinicId: c.clinicId || branch?.clinicId || null,
          clinicName: (c.clinicId && clinicNames.get(c.clinicId)) || branch?.clinicName || null,
          branchName: branch?.name || null,
        },
        lastMessagePreview: prev?.text ?? null,
        lastMessageType: prev?.type ?? null,
        lastMessageSenderId: prev?.senderId ?? null,
      };
    });
  }

  /** Keep the staff group names in sync when a clinic is renamed. */
  async renameClinicGroups(clinicId: string, clinicName: string): Promise<void> {
    await this.conversationRepo.update(
      { type: ConversationType.CLINIC_STAFF, clinicId, isGroup: true },
      { name: `${clinicName} (Équipe)` },
    );
    const branches: { id: string; label: string }[] = await this.conversationRepo.manager.query(
      `SELECT id, COALESCE(commune, 'Succursale') AS label FROM clinic_branch WHERE clinic_id = $1`,
      [clinicId],
    );
    for (const b of branches) {
      await this.conversationRepo.update(
        { type: ConversationType.BRANCH_STAFF, branchId: b.id, isGroup: true },
        { name: `${clinicName} - ${b.label}` },
      );
    }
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
    _userType?: ParticipantType,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: { conversationId, participantId: userId, isActive: true },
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
    _userType?: ParticipantType,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: { conversationId, participantId: userId, isActive: true },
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
    _userType?: ParticipantType,
    muteUntil?: Date,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: { conversationId, participantId: userId, isActive: true },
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

  /**
   * 1:1 conversation between two doctors (coworkers, Shiffa network, referrals).
   * Keyed on the unordered pair of user ids so either side finds the same thread.
   */
  async getOrCreateDoctorDoctorConversation(
    userA: string,
    userB: string,
    createdBy: string,
  ): Promise<ConversationEntity> {
    if (!userA || !userB || userA === userB) {
      throw new BadRequestException('Two different doctors are required');
    }
    const [low, high] = [userA, userB].sort();
    let conversation = await this.conversationRepo.findOne({
      where: { type: ConversationType.DOCTOR_DOCTOR, patientId: low, doctorId: high, isGroup: false },
    });
    if (!conversation) {
      conversation = await this.conversationRepo.save(
        this.conversationRepo.create({
          type: ConversationType.DOCTOR_DOCTOR,
          // patientId/doctorId hold the two doctors' user ids (ordered)
          patientId: low,
          doctorId: high,
          isGroup: false,
          isClinicStaffOnly: false,
          isPermanent: false,
          isPinnedByDefault: false,
          allowVoiceMessages: true,
          allowFileSharing: true,
          createdBy,
        }),
      );
    }
    for (const uid of [low, high]) {
      await this.addParticipant({
        conversationId: conversation.id,
        participantId: uid,
        participantType: ParticipantType.DOCTOR,
        role: ParticipantRole.MEMBER,
        canLeave: false,
      });
    }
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
      where: [
        { type: ConversationType.STAFF_DIRECT, patientId: clinicManagerId, doctorId: staffUserId, isGroup: false },
        // legacy rows created before STAFF_DIRECT existed
        { type: ConversationType.CLINIC_STAFF, patientId: clinicManagerId, doctorId: staffUserId, isGroup: false },
      ],
    });

    if (conversation) {
      return conversation;
    }

    conversation = this.conversationRepo.create({
      type: ConversationType.STAFF_DIRECT,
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
