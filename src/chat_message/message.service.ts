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
import { FileEncryptionService } from 'src/encryption/file-encryption.service';
import { ConversationType } from 'src/common/enum/all.enum';
import { randomUUID } from 'crypto';

/** Coarse file kind used by every chat client to pick a viewer. */
export function attachmentKind(mimeType?: unknown, fileName?: unknown, isDicom?: boolean): string {
  // Encrypted columns can hold their stored (object) form right after save(): never assume strings.
  const m = (typeof mimeType === 'string' ? mimeType : '').toLowerCase();
  const ext = (typeof fileName === 'string' ? fileName : '').split('.').pop()?.toLowerCase() || '';
  if (isDicom || m.includes('dicom') || ext === 'dcm' || ext === 'dicom') return 'dicom';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'file';
}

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
    private readonly fileEncryption: FileEncryptionService,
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
    await this.assertCanSend(params.conversationId, params.senderId);
    const {
      conversationId,
      senderId,
      senderType,
      content,
      replyToId,
      mentions,
    } = params;

    const me = await this.verifyParticipant(conversationId, senderId, senderType);

    const message = this.messageRepo.create({
      conversationId,
      senderId,
      senderType: me.participantType,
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
    await this.assertCanSend(params.conversationId, params.senderId);
    const me = await this.verifyParticipant(
      params.conversationId,
      params.senderId,
      params.senderType,
    );
    if (params.voiceData?.url?.startsWith('/chat/attachments/')) {
      await this.claimAttachments(params.conversationId, params.senderId, [params.voiceData.url.split('/').pop()!], null);
    }

    const message = this.messageRepo.create({
      conversationId: params.conversationId,
      senderId: params.senderId,
      senderType: me.participantType,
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
      id?: string;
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
    await this.assertCanSend(params.conversationId, params.senderId);
    const me = await this.verifyParticipant(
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
      senderType: me.participantType,
      content: params.caption || '[File Attachment]',
      messageType: MessageType.FILE,
      senderIpAddress: params.metadata?.ipAddress,
      deviceInfo: params.metadata?.deviceInfo,
    });

    const saved = await this.messageRepo.save(message);

    // Files uploaded through /upload already have a row: attach it to this message.
    const uploadedIds = params.attachments.map((a) => a.id).filter(Boolean) as string[];
    const claimed = uploadedIds.length
      ? await this.claimAttachments(params.conversationId, params.senderId, uploadedIds, saved.id)
      : new Map<string, FileAttachmentEntity>();

    // Anything else (shared medical documents, legacy public URLs) gets a row now.
    const fresh = params.attachments.filter((a) => !a.id || !claimed.has(a.id));
    const freshRows = fresh.length
      ? await this.fileAttachmentRepo.save(
          fresh.map((file) =>
            this.fileAttachmentRepo.create({
              messageId: saved.id,
              conversationId: params.conversationId,
              uploadedBy: params.senderId,
              uploadedByType: me.participantType,
              fileUrl: file.url,
              fileName: file.fileName,
              originalFileName: String(file.fileName || 'file').slice(0, 100),
              fileSizeBytes: file.fileSize || 0,
              mimeType: (file.mimeType || 'application/octet-stream').slice(0, 100),
              fileType: String(file.fileType || attachmentKind(file.mimeType, file.fileName, file.isDicom)).toUpperCase().slice(0, 20),
              thumbnailUrl: file.thumbnailUrl,
              isScanned: false,
              scanResult: null,
              fileHash: file.fileHash,
              isEncrypted: false,
              isMedicalRecord: !!file.medicalDocumentId,
            }),
          ),
        )
      : [];
    const freshByInput = new Map(fresh.map((f, i) => [f, freshRows[i]]));

    saved.attachments = params.attachments.map((input) => {
      const row = (input.id && claimed.get(input.id)) || freshByInput.get(input)!;
      const plainName = [row.fileName, input.fileName, row.originalFileName].find((v) => typeof v === 'string' && v) as string | undefined;
      const plainUrl = [row.fileUrl, input.url].find((v) => typeof v === 'string' && v) as string | undefined;
      const isDicom =
        input.isDicom ??
        attachmentKind(row.mimeType, plainName) === 'dicom';
      return {
        id: row.id,
        // Uploaded files are served by the membership-checked endpoint.
        url: row.encryptionMetadata || row.isEncrypted ? `/chat/attachments/${row.id}` : plainUrl,
        fileName: plainName ?? 'file',
        fileSize: Number(row.fileSizeBytes),
        mimeType: row.mimeType,
        thumbnailUrl: row.thumbnailUrl,
        uploadedBy: row.uploadedBy,
        uploadedAt: (row.uploadedAt || new Date()).toISOString(),
        isDicom,
        kind: attachmentKind(row.mimeType, plainName, isDicom),
        medicalDocumentId: input.medicalDocumentId,
      } as any;
    });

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
    const me = await this.verifyParticipant(
      params.conversationId,
      params.userId,
      params.userType,
    );

    const isDicom = attachmentKind(params.file.mimetype, params.file.originalname) === 'dicom';

    // Medical content: encrypted at rest in the private bucket, never a public URL.
    const { encrypted, metadata } = this.fileEncryption.encryptBuffer(params.file.buffer, {
      originalName: params.file.originalname,
      mimeType: params.file.mimetype,
    });
    const objectKey = `chat/${params.conversationId}/${randomUUID()}.enc`;
    await this.storageService.uploadExactBuffer('medoc', objectKey, encrypted);

    const row = await this.saveAttachmentOrCleanup(objectKey, () => this.fileAttachmentRepo.save(
      this.fileAttachmentRepo.create({
        messageId: null,
        conversationId: params.conversationId,
        uploadedBy: params.userId,
        uploadedByType: me.participantType,
        fileUrl: objectKey,
        fileName: params.file.originalname,
        originalFileName: (params.file.originalname || 'file').slice(0, 100),
        fileSizeBytes: params.file.size,
        mimeType: (params.file.mimetype || 'application/octet-stream').slice(0, 100),
        fileType: attachmentKind(params.file.mimetype, params.file.originalname, isDicom).toUpperCase(),
        isScanned: false,
        isEncrypted: true,
        encryptionMetadata: metadata as any,
      }),
    ));

    return {
      id: row.id,
      url: `/chat/attachments/${row.id}`,
      fileName: params.file.originalname,
      fileSize: params.file.size,
      mimeType: params.file.mimetype,
      isDicom,
      kind: attachmentKind(params.file.mimetype, params.file.originalname, isDicom),
      medicalDocumentId: null,
    } as any;
  }

  /** Save an attachment row; if that fails, remove the file that was just stored. */
  private async saveAttachmentOrCleanup<T>(objectKey: string, save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (e) {
      await this.storageService.deleteExactFile('medoc', objectKey).catch(() => undefined);
      throw e;
    }
  }

  /** Link uploaded rows (no message yet) to a message; only the uploader, only this conversation. */
  private async claimAttachments(
    conversationId: string,
    userId: string,
    ids: string[],
    messageId: string | null,
  ): Promise<Map<string, FileAttachmentEntity>> {
    const rows = await this.fileAttachmentRepo.find({ where: { id: In(ids), conversationId, uploadedBy: userId } });
    for (const r of rows) {
      if (messageId && !r.messageId) r.messageId = messageId;
    }
    if (messageId) await this.fileAttachmentRepo.save(rows);
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Decrypted bytes of a chat attachment — members of the conversation only. */
  async getAttachmentFile(attachmentId: string, userId: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    const row = await this.fileAttachmentRepo.findOne({ where: { id: attachmentId } });
    if (!row || row.isDeleted) throw new NotFoundException('Attachment not found');
    await this.verifyParticipant(row.conversationId, userId);
    let buffer: Buffer;
    if (row.encryptionMetadata) {
      const enc = await this.storageService.downloadFile('medoc', row.fileUrl);
      buffer = this.fileEncryption.decryptBuffer(enc, row.encryptionMetadata as any);
    } else if (/^https?:\/\//i.test(row.fileUrl)) {
      buffer = await this.storageService.downloadFromUrl(row.fileUrl);
    } else {
      buffer = await this.storageService.downloadFile('medoc', row.fileUrl);
    }
    await this.fileAttachmentRepo.increment({ id: row.id }, 'downloadCount', 1).catch(() => undefined);
    return { buffer, mimeType: row.mimeType || 'application/octet-stream', fileName: row.fileName || 'file' };
  }

  async shareMedicalDocument(params: {
    conversationId: string;
    medicalDocumentId: string;
    userId: string;
    userType: ParticipantType;
  }): Promise<MessageEntity> {
    await this.assertCanSend(params.conversationId, params.userId);
    const me = await this.verifyParticipant(
      params.conversationId,
      params.userId,
      params.userType,
    );
    params.userType = me.participantType;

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
    // The patient (owner) or whoever uploaded it may share it. Recipients
    // still need access to open it: /medical-documents/:id/view is access-checked.
    if (doc.userId && doc.userId !== params.userId && doc.uploaderId !== params.userId) {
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
    const participant = await this.verifyParticipant(conversationId, userId, params.userType);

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
    // Older chat files in the public profile bucket, saved as "/storage/profile/chat/…" or as a
    // full public URL: no route serves those paths, so they go through the proxy too.
    const profile = /(?:^|\/)profile\/(chat\/[^?#]+)/.exec(url);
    if (profile && !url.includes('/medoc/')) {
      return `/chat/files/proxy?bucket=profile&key=${encodeURIComponent(decodeURIComponent(profile[1]))}`;
    }
    // Only touch medoc bucket plain URLs (not invoice/ bucket)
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

    if (message.senderId !== params.userId) {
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

    if (message.senderId !== params.userId) {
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

  /**
   * The caller's membership row (one per user per conversation). Throws if the
   * user is not a member. The only self-repair is for the two parties of a
   * 1:1 conversation whose row was lost (they ARE the conversation); nobody
   * else is ever auto-added.
   */
  /**
   * Chat requests: while a patient's request is PENDING the patient may only
   * send the request message itself; after a decline, nothing. When the doctor
   * side writes in a pending/declined request, that accepts it.
   */
  private async assertCanSend(conversationId: string, senderId: string): Promise<void> {
    const conv = await this.conversationRepo.findOne({
      where: { id: conversationId },
      select: ['id', 'requestStatus', 'requestedBy', 'patientId', 'doctorId'] as any,
    });
    if (!conv || !conv.requestStatus || conv.requestStatus === 'ACTIVE') return;
    if (conv.requestedBy && conv.requestedBy === senderId) {
      if (conv.requestStatus === 'DECLINED') {
        throw new ForbiddenException('The doctor declined this chat request');
      }
      const sent = await this.messageRepo.count({ where: { conversationId, senderId } as any });
      if (sent >= 1) throw new ForbiddenException('Waiting for the doctor to accept your chat request');
      return;
    }
    await this.conversationRepo.update(conv.id, { requestStatus: 'ACTIVE', respondedAt: new Date() } as any);
    this.eventEmitter.emit('chat.request.accepted', { conversationId: conv.id, by: senderId });
  }

  private async verifyParticipant(
    conversationId: string,
    userId: string,
    _userType?: ParticipantType,
  ): Promise<ConversationParticipantEntity> {
    const participant = await this.participantRepo.findOne({
      where: { conversationId, participantId: userId, isActive: true },
    });
    if (participant) return participant;

    const conv = await this.conversationRepo.findOne({ where: { id: conversationId } });
    const oneToOne = new Set<string>([
      ConversationType.PATIENT_DOCTOR,
      ConversationType.CLINIC_DOCTOR,
      ConversationType.CLINIC_PATIENT,
      ConversationType.DOCTOR_DOCTOR,
      ConversationType.STAFF_DIRECT,
    ]);
    if (conv && !conv.isGroup && oneToOne.has(conv.type) && (conv.patientId === userId || conv.doctorId === userId)) {
      const type =
        conv.type === ConversationType.PATIENT_DOCTOR
          ? conv.patientId === userId ? ParticipantType.PATIENT : ParticipantType.DOCTOR
          : conv.type === ConversationType.CLINIC_PATIENT && conv.doctorId === userId
            ? ParticipantType.PATIENT
            : conv.type === ConversationType.DOCTOR_DOCTOR
              ? ParticipantType.DOCTOR
              : conv.patientId === userId ? ParticipantType.CLINIC_MANAGER : ParticipantType.DOCTOR;
      const existing = await this.participantRepo.findOne({ where: { conversationId, participantId: userId } });
      if (existing) {
        existing.isActive = true;
        return this.participantRepo.save(existing);
      }
      return this.participantRepo.save(
        this.participantRepo.create({ conversationId, participantId: userId, participantType: type, isActive: true, role: ParticipantRole.MEMBER }),
      );
    }
    throw new ForbiddenException('Not a participant of this conversation');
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
