import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { In, MoreThan, Repository } from 'typeorm';
import { MessageEntity } from './entity/message.entity';
import { ConversationParticipantEntity } from './entity/conversation_participant.entity';
import { MessageReadReceiptEntity } from './entity/message_read_receipt.entity';
import { ConversationEntity } from './entity/conversation.entity';
import { FileAttachmentEntity } from './entity/file_attachment.entity';
import {
  MessageType,
  ParticipantRole,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { StorageService } from 'src/storage/storage.service';

@Injectable()
export class MessageService {
  private readonly logger = new Logger(MessageService.name);
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    @InjectRepository(ConversationParticipantEntity)
    private readonly participantRepo: Repository<ConversationParticipantEntity>,
    @InjectRepository(MessageReadReceiptEntity)
    private readonly readReceiptRepo: Repository<MessageReadReceiptEntity>,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(FileAttachmentEntity)
    private readonly fileAttachmentRepo: Repository<FileAttachmentEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(MedicalDocumentEntity)
    private readonly medicalDocRepo: Repository<MedicalDocumentEntity>,
    private readonly storageService: StorageService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Resolve a user's full name from their ID.
   * Used to enrich socket events with a human-readable sender name so the
   * frontend never has to fall back to "Someone" in toast notifications.
   */
  private async resolveSenderName(userId: string): Promise<string> {
    try {
      const user = await this.userRepo.findOne({
        where: { id: userId },
        select: ['id', 'firstName', 'lastName'],
      });
      if (user) return `${user.firstName} ${user.lastName}`.trim();
    } catch {
      // Never let a name lookup failure break a message send
    }
    return '';
  }

  async sendTextMessage(params: {
    conversationId: string;
    senderId: string;
    senderType: ParticipantType;
    content: string;
    replyToId?: string;
    mentions?: Array<{
      userId: string;
      userName: string;
      offset: number;
      length: number;
    }>;
    metadata?: { ipAddress?: string; deviceInfo?: string };
  }): Promise<MessageEntity> {
    const {
      conversationId,
      senderId,
      senderType,
      content,
      replyToId,
      mentions,
    } = params;

    await this.verifyParticipant(conversationId, senderId, senderType);

    const message = this.messageRepo.create({
      conversationId,
      senderId,
      senderType,
      content,
      messageType: MessageType.TEXT,
      replyToId,
      mentions,
      senderIpAddress: params.metadata?.ipAddress,
      deviceInfo: params.metadata?.deviceInfo,
    });

    const saved = await this.messageRepo.save(message);

    // Load replyTo relation if this is a reply
    if (replyToId) {
      const withReply = await this.messageRepo.findOne({
        where: { id: saved.id },
        relations: ['replyTo'],
      });
      if (withReply?.replyTo) {
        saved.replyTo = withReply.replyTo;
      }
    }

    await this.updateConversationLastMessage(conversationId, saved.sentAt);
    await this.incrementUnreadCounts(conversationId, senderId);

    // Resolve sender name so the frontend can display it in notifications
    // without falling back to "Someone". Run in parallel with the emit.
    const senderName = await this.resolveSenderName(senderId);

    this.eventEmitter.emit('message.sent', {
      message: { ...saved, senderName },
      conversationId,
    });

    if (mentions && mentions.length > 0) {
      // senderName is already resolved above via resolveSenderName() — reuse it
      const mentionSenderName = senderName || senderId;

      for (const mention of mentions) {
        this.eventEmitter.emit('chat.user.mentioned', {
          eventName: 'chat.user.mentioned',
          conversationId,
          senderId,
          recipientIds: [mention.userId],
          channels: ['IN_APP'],
          context: {
            senderName: mentionSenderName,
            messagePreview: content.substring(0, 100),
          },
          data: { messageId: saved.id },
        });

        // Emit directly to the user's socket room for real-time mention notification
        this.eventEmitter.emit('user.mentioned', {
          userId: mention.userId,
          conversationId,
          messageId: saved.id,
          mentionedBy: senderId,
          senderName: mentionSenderName,
          messagePreview: content.substring(0, 150),
        });
      }
    }

    return saved;
  }

  async sendVoiceMessage(params: {
    conversationId: string;
    senderId: string;
    senderType: ParticipantType;
    voiceData: {
      url: string;
      duration: number;
      waveform?: number[];
      fileSize: number;
      mimeType: string;
      transcription?: string;
    };
    metadata?: { ipAddress?: string; deviceInfo?: string };
  }): Promise<MessageEntity> {
    await this.verifyParticipant(
      params.conversationId,
      params.senderId,
      params.senderType,
    );

    const message = this.messageRepo.create({
      conversationId: params.conversationId,
      senderId: params.senderId,
      senderType: params.senderType,
      content: '[Voice Message]',
      messageType: MessageType.VOICE,
      voiceData: params.voiceData,
      senderIpAddress: params.metadata?.ipAddress,
      deviceInfo: params.metadata?.deviceInfo,
    });

    const saved = await this.messageRepo.save(message);
    await this.updateConversationLastMessage(
      params.conversationId,
      saved.sentAt,
    );
    await this.incrementUnreadCounts(params.conversationId, params.senderId);

    const senderName = await this.resolveSenderName(params.senderId);

    this.eventEmitter.emit('message.sent', {
      message: { ...saved, senderName },
      conversationId: params.conversationId,
    });

    return saved;
  }

  async sendFileMessage(params: {
    conversationId: string;
    senderId: string;
    senderType: ParticipantType;
    attachments: Array<{
      url: string;
      fileName: string;
      fileSize: number;
      mimeType: string;
      thumbnailUrl?: string;
      fileHash?: string;
      fileType?: string;
      isDicom?: boolean;
      medicalDocumentId?: string;
    }>;
    caption?: string;
    metadata?: { ipAddress?: string; deviceInfo?: string };
  }): Promise<MessageEntity> {
    await this.verifyParticipant(
      params.conversationId,
      params.senderId,
      params.senderType,
    );

    if (!params.attachments || params.attachments.length === 0) {
      throw new BadRequestException('attachments are required');
    }

    const message = this.messageRepo.create({
      conversationId: params.conversationId,
      senderId: params.senderId,
      senderType: params.senderType,
      content: params.caption || '[File Attachment]',
      messageType: MessageType.FILE,
      senderIpAddress: params.metadata?.ipAddress,
      deviceInfo: params.metadata?.deviceInfo,
    });

    const saved = await this.messageRepo.save(message);

    const attachmentEntities = params.attachments.map((file) =>
      this.fileAttachmentRepo.create({
        messageId: saved.id,
        conversationId: params.conversationId,
        uploadedBy: params.senderId,
        uploadedByType: params.senderType,
        fileUrl: file.url,
        fileName: file.fileName,
        originalFileName: file.fileName,
        fileSizeBytes: file.fileSize,
        mimeType: file.mimeType,
        fileType: file.fileType || 'OTHER',
        thumbnailUrl: file.thumbnailUrl,
        isScanned: false,
        scanResult: null,
        fileHash: file.fileHash,
        isEncrypted: true,
      }),
    );

    const savedAttachments =
      await this.fileAttachmentRepo.save(attachmentEntities);

    saved.attachments = savedAttachments.map((file, idx) => ({
      id: file.id,
      url: file.fileUrl,
      fileName: file.fileName,
      fileSize: Number(file.fileSizeBytes),
      mimeType: file.mimeType,
      thumbnailUrl: file.thumbnailUrl,
      uploadedBy: file.uploadedBy,
      uploadedAt: file.uploadedAt.toISOString(),
      isDicom:
        params.attachments[idx]?.isDicom ??
        (file.mimeType === 'application/dicom' ||
          file.fileName?.toLowerCase().endsWith('.dcm') ||
          file.fileName?.toLowerCase().endsWith('.dicom')),
      medicalDocumentId: params.attachments[idx]?.medicalDocumentId,
    }));

    const savedMessage = await this.messageRepo.save(saved);
    await this.updateConversationLastMessage(
      params.conversationId,
      savedMessage.sentAt,
    );
    await this.incrementUnreadCounts(params.conversationId, params.senderId);

    const senderName = await this.resolveSenderName(params.senderId);

    this.eventEmitter.emit('message.sent', {
      message: { ...savedMessage, senderName },
      conversationId: params.conversationId,
    });

    return savedMessage;
  }

  async sendSystemMessage(params: {
    conversationId: string;
    action: string;
    metadata: Record<string, any>;
    triggeredBy?: string;
    triggeredByType?: ParticipantType;
    content?: string;
  }): Promise<MessageEntity> {
    const message = this.messageRepo.create({
      conversationId: params.conversationId,
      senderId: params.triggeredBy || '00000000-0000-0000-0000-000000000000',
      senderType: params.triggeredByType || ParticipantType.DOCTOR,
      content: params.content || '',
      messageType: MessageType.SYSTEM,
      isSystemMessage: true,
      systemMessageData: {
        action: params.action,
        metadata: params.metadata,
      },
    });

    const saved = await this.messageRepo.save(message);
    await this.updateConversationLastMessage(
      params.conversationId,
      saved.sentAt,
    );

    this.eventEmitter.emit('message.sent', {
      message: saved,
      conversationId: params.conversationId,
    });

    return saved;
  }

  async uploadAttachment(params: {
    conversationId: string;
    file: Express.Multer.File;
    userId: string;
    userType: ParticipantType;
  }): Promise<{
    url: string;
    fileName: string;
    fileSize: number;
    mimeType: string;
    isDicom: boolean;
    medicalDocumentId: string | null;
  }> {
    await this.verifyParticipant(
      params.conversationId,
      params.userId,
      params.userType,
    );

    const isDicom =
      params.file.mimetype === 'application/dicom' ||
      params.file.originalname?.toLowerCase().endsWith('.dcm') ||
      params.file.originalname?.toLowerCase().endsWith('.dicom');

    const result = await this.storageService.uploadFile(params.file, {
      bucket: 'profile',
      folder: 'chat',
    });

    return {
      url: result.publicUrl,
      fileName: params.file.originalname,
      fileSize: params.file.size,
      mimeType: params.file.mimetype,
      isDicom,
      medicalDocumentId: null,
    };
  }

  async shareMedicalDocument(params: {
    conversationId: string;
    medicalDocumentId: string;
    userId: string;
    userType: ParticipantType;
  }): Promise<MessageEntity> {
    await this.verifyParticipant(
      params.conversationId,
      params.userId,
      params.userType,
    );

    const doc = await this.medicalDocRepo.findOne({
      where: { id: params.medicalDocumentId },
    });

    if (!doc) {
      throw new NotFoundException('Medical document not found');
    }

    // ── Ownership check ──────────────────────────────────────────────────────
    // The document must belong to the requesting user.
    // Doctors/clinic managers sharing a patient document go through a different
    // flow (they have explicit access granted via the medical_document service).
    if (doc.userId && doc.userId !== params.userId) {
      throw new ForbiddenException(
        'You do not have permission to share this document',
      );
    }

    const ext = doc.fileExtension?.toLowerCase() || '';
    const docType = doc.documentType?.toUpperCase() || '';
    const isDicom =
      ext === 'dcm' ||
      ext === 'dicom' ||
      ext === 'zip' ||
      docType === 'DICOM' ||
      docType === 'DICOM_SERIES' ||
      docType === 'RADIOLOGY' ||
      (Array.isArray(doc.tags) && doc.tags.includes('dicom')) ||
      doc.fileUrl?.toLowerCase().includes('.dcm');

    const mimeType = isDicom
      ? 'application/dicom'
      : ext === 'pdf'
        ? 'application/pdf'
        : ext === 'png'
          ? 'image/png'
          : ext === 'jpg' || ext === 'jpeg'
            ? 'image/jpeg'
            : 'application/octet-stream';

    // Shared medical documents use the backend's authenticated decrypted download route,
    // or fall back to doc.fileUrl if missing.
    const sharedUrl = doc.id
      ? `/medical-documents/${doc.id}/view`
      : doc.fileUrl || '';

    const attachment = {
      url: sharedUrl,
      fileName: doc.title || `Medical_Document.${doc.fileExtension || 'pdf'}`,
      fileSize: Number(doc.fileSize) || 0,
      mimeType,
      fileType: isDicom ? 'DICOM' : 'DOCUMENT',
      isDicom,
      medicalDocumentId: doc.id,
    };

    return this.sendFileMessage({
      conversationId: params.conversationId,
      senderId: params.userId,
      senderType: params.userType,
      attachments: [attachment],
      caption: `Shared from medical records: ${attachment.fileName}`,
    });
  }

  async markAsRead(params: {
    conversationId: string;
    userId: string;
    userType: ParticipantType;
    messageIds?: string[];
  }): Promise<void> {
    const { conversationId, userId, messageIds } = params;

    // ── Resolve the participant record ────────────────────────────────────────
    // The caller may send a userType that doesn't match the participant row
    // (e.g. a doctor-who-is-clinic-owner sends CLINIC_MANAGER but was added as
    // DOCTOR). We verify the caller is a member, then use the DB's actual type
    // for all subsequent writes so we always hit the right row.
    await this.verifyParticipant(conversationId, userId, params.userType);

    const participant = await this.participantRepo.findOne({
      where: {
        conversationId,
        participantId: userId,
        isActive: true,
      },
    });

    if (!participant) return; // verifyParticipant would have thrown already

    const resolvedUserType = participant.participantType;

    let messages: MessageEntity[] = [];

    if (messageIds && messageIds.length > 0) {
      messages = await this.messageRepo.find({
        where: { id: In(messageIds), conversationId },
      });
    } else {
      messages = await this.messageRepo.find({
        where: {
          conversationId,
          sentAt: MoreThan(participant.lastReadAt || new Date(0)),
          isDeleted: false,
        },
      });
    }

    if (messages.length === 0) {
      await this.participantRepo.update(
        {
          conversationId,
          participantId: userId,
          participantType: resolvedUserType,
        },
        { lastReadAt: new Date(), unreadCount: 0 },
      );
      return;
    }

    // ── Upsert read receipts (ON CONFLICT DO NOTHING) ─────────────────────────
    // Using TypeORM's createQueryBuilder + orIgnore() to safely perform
    // INSERT ... ON CONFLICT DO NOTHING without manual SQL parameter casting.
    if (messages.length > 0) {
      await this.readReceiptRepo
        .createQueryBuilder()
        .insert()
        .into(MessageReadReceiptEntity)
        .values(
          messages.map((msg) => ({
            messageId: msg.id,
            participantId: userId,
            participantType: resolvedUserType,
          })),
        )
        .orIgnore()
        .execute();
    }

    await this.participantRepo.update(
      {
        conversationId,
        participantId: userId,
        participantType: resolvedUserType,
      },
      { lastReadAt: new Date(), unreadCount: 0 },
    );

    this.eventEmitter.emit('messages.read', {
      conversationId,
      userId,
      messageIds: messages.map((m) => m.id),
    });
  }

  /**
   * Convert a legacy plain medoc URL into a backend proxy URL so the browser
   * never directly hits the private S3 bucket (which causes AccessDenied or
   * SignatureDoesNotMatch when the public host differs from the signing host).
   *
   * Returns a /chat/files/proxy?key=<objectKey> path that the backend serves
   * by fetching from S3 server-side and streaming to the client.
   */
  private refreshMedocUrl(url: string | undefined | null): string {
    if (!url) return url ?? '';
    // Already a proxy URL — don't rewrite
    if (url.startsWith('/chat/files/proxy')) return url;
    // Only touch medoc bucket plain URLs (not profile/ or invoice/ bucket)
    if (!url.includes('/medoc/')) return url;
    const key = this.storageService.extractObjectKeyFromUrl('medoc', url);
    if (!key) return url;
    // Route through backend proxy — no signature required client-side
    return `/chat/files/proxy?key=${encodeURIComponent(key)}`;
  }

  async getMessages(params: {
    conversationId: string;
    userId: string;
    userType: ParticipantType;
    limit?: number;
    before?: string;
  }): Promise<MessageEntity[]> {
    await this.verifyParticipant(
      params.conversationId,
      params.userId,
      params.userType,
    );

    const query = this.messageRepo
      .createQueryBuilder('msg')
      .leftJoinAndSelect('msg.replyTo', 'replyMsg')
      .where('msg.conversationId = :conversationId', {
        conversationId: params.conversationId,
      })
      .andWhere('msg.isDeleted = false')
      .orderBy('msg.sentAt', 'DESC')
      .limit(params.limit || 50);

    if (params.before) {
      const beforeMessage = await this.messageRepo.findOne({
        where: { id: params.before },
      });
      if (beforeMessage) {
        query.andWhere('msg.sentAt < :before', {
          before: beforeMessage.sentAt,
        });
      }
    }

    const messages = await query.getMany();

    // ── Rewrite any legacy medoc attachment URLs to the backend proxy ──────────
    // Files uploaded before the profile-bucket migration are stored with plain
    // medoc URLs. We convert them to /chat/files/proxy?key=... so the browser
    // fetches them via the authenticated NestJS proxy instead of hitting the
    // private S3 bucket directly (which causes AccessDenied / SignatureDoesNotMatch).
    for (const msg of messages) {
      if (msg.attachments?.length) {
        msg.attachments = msg.attachments.map((att) => ({
          ...att,
          url: this.refreshMedocUrl(att.url),
        }));
      }
      if (msg.voiceData?.url) {
        msg.voiceData = {
          ...msg.voiceData,
          url: this.refreshMedocUrl(msg.voiceData.url),
        };
      }
    }

    return messages;
  }

  async deleteMessage(params: {
    messageId: string;
    userId: string;
    userType: ParticipantType;
  }): Promise<void> {
    const message = await this.messageRepo.findOne({
      where: { id: params.messageId },
    });

    if (!message) {
      throw new NotFoundException('Message not found');
    }

    if (
      message.senderId !== params.userId ||
      message.senderType !== params.userType
    ) {
      throw new ForbiddenException('Cannot delete this message');
    }

    message.isDeleted = true;
    message.deletedAt = new Date();
    message.deletedBy = params.userId;
    message.content = '[Message deleted]';
    message.attachments = null;
    message.voiceData = null;

    await this.messageRepo.save(message);

    this.eventEmitter.emit('message.deleted', {
      messageId: message.id,
      conversationId: message.conversationId,
    });
  }

  async editMessage(params: {
    messageId: string;
    userId: string;
    userType: ParticipantType;
    newContent: string;
  }): Promise<MessageEntity> {
    const message = await this.messageRepo.findOne({
      where: { id: params.messageId },
    });

    if (!message) {
      throw new NotFoundException('Message not found');
    }

    if (
      message.senderId !== params.userId ||
      message.senderType !== params.userType
    ) {
      throw new ForbiddenException('Cannot edit this message');
    }

    if (message.messageType !== MessageType.TEXT) {
      throw new BadRequestException('Can only edit text messages');
    }

    message.content = params.newContent;
    message.isEdited = true;
    message.editedAt = new Date();

    const saved = await this.messageRepo.save(message);

    this.eventEmitter.emit('message.edited', {
      message: saved,
      conversationId: message.conversationId,
    });

    return saved;
  }

  private async verifyParticipant(
    conversationId: string,
    userId: string,
    userType?: ParticipantType,
  ): Promise<void> {
    // 1. Check exact match with userType
    let participant = userType
      ? await this.participantRepo.findOne({
          where: {
            conversationId,
            participantId: userId,
            participantType: userType,
            isActive: true,
          },
        })
      : null;

    // 2. If not found, check any active participation for this userId in this conversation
    if (!participant) {
      participant = await this.participantRepo.findOne({
        where: {
          conversationId,
          participantId: userId,
          isActive: true,
        },
      });
    }

    // 3. Fallback: check if user is the conversation creator or directly referenced as doctor/patient
    if (!participant) {
      const conv = await this.conversationRepo.findOne({
        where: { id: conversationId },
      });
      if (
        conv &&
        (conv.createdBy === userId ||
          conv.patientId === userId ||
          conv.doctorId === userId)
      ) {
        try {
          const newPart = this.participantRepo.create({
            conversationId,
            participantId: userId,
            participantType: userType || ParticipantType.CLINIC_MANAGER,
            isActive: true,
            role:
              conv.createdBy === userId
                ? ParticipantRole.OWNER
                : ParticipantRole.MEMBER,
          });
          await this.participantRepo.save(newPart);
          return;
        } catch {
          return;
        }
      }
    }

    if (!participant) {
      throw new ForbiddenException('Not a participant of this conversation');
    }
  }

  private async updateConversationLastMessage(
    conversationId: string,
    timestamp: Date,
  ): Promise<void> {
    await this.conversationRepo.update(
      { id: conversationId },
      { lastMessageAt: timestamp },
    );
    await this.conversationRepo.increment(
      { id: conversationId },
      'messageCount',
      1,
    );
  }

  private async incrementUnreadCounts(
    conversationId: string,
    excludeUserId: string,
  ): Promise<void> {
    await this.participantRepo
      .createQueryBuilder()
      .update()
      .set({ unreadCount: () => '"unreadCount" + 1' })
      .where('conversation_id = :conversationId', { conversationId })
      .andWhere('"participantId" != :excludeUserId', { excludeUserId })
      .andWhere('"isActive" = true')
      .execute();
  }
}
