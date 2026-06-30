import {
  BadRequestException,
  ForbiddenException,
  Injectable,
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
import { MessageType, ParticipantType } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';

@Injectable()
export class MessageService {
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
    private readonly eventEmitter: EventEmitter2,
  ) {}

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

    this.eventEmitter.emit('message.sent', {
      message: saved,
      conversationId,
    });

    if (mentions && mentions.length > 0) {
      // Resolve sender's real name for notifications
      let senderName = senderId;
      try {
        const senderUser = await this.userRepo.findOne({
          where: { id: senderId },
          select: ['id', 'firstName', 'lastName'],
        });
        if (senderUser) {
          senderName = `${senderUser.firstName} ${senderUser.lastName}`.trim();
        }
      } catch (e) {
        // Fallback to senderId if user lookup fails
      }

      for (const mention of mentions) {
        this.eventEmitter.emit('chat.user.mentioned', {
          eventName: 'chat.user.mentioned',
          conversationId,
          senderId,
          recipientIds: [mention.userId],
          channels: ['IN_APP'],
          context: {
            senderName,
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
          senderName,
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

    this.eventEmitter.emit('message.sent', {
      message: saved,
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

    saved.attachments = savedAttachments.map((file) => ({
      id: file.id,
      url: file.fileUrl,
      fileName: file.fileName,
      fileSize: Number(file.fileSizeBytes),
      mimeType: file.mimeType,
      thumbnailUrl: file.thumbnailUrl,
      uploadedBy: file.uploadedBy,
      uploadedAt: file.uploadedAt.toISOString(),
    }));

    const savedMessage = await this.messageRepo.save(saved);
    await this.updateConversationLastMessage(
      params.conversationId,
      savedMessage.sentAt,
    );
    await this.incrementUnreadCounts(params.conversationId, params.senderId);

    this.eventEmitter.emit('message.sent', {
      message: savedMessage,
      conversationId: params.conversationId,
    });

    return savedMessage;
  }

  async markAsRead(params: {
    conversationId: string;
    userId: string;
    userType: ParticipantType;
    messageIds?: string[];
  }): Promise<void> {
    const { conversationId, userId, userType, messageIds } = params;

    await this.verifyParticipant(conversationId, userId, userType);

    let messages: MessageEntity[] = [];

    if (messageIds && messageIds.length > 0) {
      messages = await this.messageRepo.find({
        where: { id: In(messageIds), conversationId },
      });
    } else {
      const participant = await this.participantRepo.findOne({
        where: {
          conversationId,
          participantId: userId,
          participantType: userType,
        },
      });

      messages = await this.messageRepo.find({
        where: {
          conversationId,
          sentAt: MoreThan(participant?.lastReadAt || new Date(0)),
          isDeleted: false,
        },
      });
    }

    if (messages.length === 0) {
      await this.participantRepo.update(
        { conversationId, participantId: userId, participantType: userType },
        { lastReadAt: new Date(), unreadCount: 0 },
      );
      return;
    }

    const existingReceipts = await this.readReceiptRepo.find({
      where: {
        messageId: In(messages.map((m) => m.id)),
        participantId: userId,
        participantType: userType,
      },
    });

    const existingIds = new Set(existingReceipts.map((r) => r.messageId));
    const receipts = messages
      .filter((msg) => !existingIds.has(msg.id))
      .map((msg) =>
        this.readReceiptRepo.create({
          messageId: msg.id,
          participantId: userId,
          participantType: userType,
        }),
      );

    if (receipts.length > 0) {
      await this.readReceiptRepo.save(receipts);
    }

    await this.participantRepo.update(
      { conversationId, participantId: userId, participantType: userType },
      { lastReadAt: new Date(), unreadCount: 0 },
    );

    this.eventEmitter.emit('messages.read', {
      conversationId,
      userId,
      messageIds: messages.map((m) => m.id),
    });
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

    return query.getMany();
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
    userType: ParticipantType,
  ): Promise<void> {
    const participant = await this.participantRepo.findOne({
      where: {
        conversationId,
        participantId: userId,
        participantType: userType,
        isActive: true,
      },
    });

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
