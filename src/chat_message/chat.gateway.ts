import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { MessageService } from './message.service';
import { TypingIndicatorService } from './typing_indicator.service';
import { ConversationService } from './conversation.service';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ParticipantType } from 'src/common/enum/all.enum';

@WebSocketGateway({
  namespace: 'chat',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class ChatGateway {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly messageService: MessageService,
    private readonly typingService: TypingIndicatorService,
    private readonly conversationService: ConversationService,
    private readonly eventEmitter: EventEmitter2,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.eventEmitter.on('message.sent', (data) =>
      this.handleMessageSent(data),
    );
    this.eventEmitter.on('message.edited', (data) =>
      this.handleMessageEdited(data),
    );
    this.eventEmitter.on('message.deleted', (data) =>
      this.handleMessageDeleted(data),
    );
    this.eventEmitter.on('messages.read', (data) =>
      this.handleMessagesRead(data),
    );
    this.eventEmitter.on('typing.started', (data) =>
      this.handleTypingStarted(data),
    );
    this.eventEmitter.on('typing.stopped', (data) =>
      this.handleTypingStopped(data),
    );
    this.eventEmitter.on('user.mentioned', (data) =>
      this.handleUserMentioned(data),
    );
  }

  async handleConnection(client: Socket) {
    try {
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace('Bearer ', '') ||
        this.extractTokenFromCookies(client);

      if (!token) {
        this.logger.warn(`Chat client ${client.id} connected without token`);
        client.disconnect(true);
        return;
      }

      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      const userId = payload.sub;
      const userType = client.handshake.auth?.userType;

      if (!userId || !userType) {
        client.disconnect(true);
        return;
      }

      client.data.userId = userId;
      client.data.userType = userType;

      const conversations = await this.conversationService.getUserConversations(
        userId,
        userType as ParticipantType,
      );

      conversations.forEach((conv) => {
        client.join(`conversation:${conv.id}`);
      });

      client.join(`user:${userId}`);
    } catch (error) {
      this.logger.warn(
        `Chat client ${client.id} auth failed: ${error.message}`,
      );
      client.disconnect(true);
    }
  }

  @SubscribeMessage('join_conversation')
  async handleJoinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    client.join(`conversation:${data.conversationId}`);
  }

  @SubscribeMessage('leave_conversation')
  async handleLeaveConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    client.leave(`conversation:${data.conversationId}`);
  }

  @SubscribeMessage('typing_start')
  async handleTypingStart(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: {
      conversationId: string;
      userId: string;
      userType: string;
      userName?: string;
    },
  ) {
    await this.typingService.startTyping(data);
  }

  @SubscribeMessage('typing_stop')
  async handleTypingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; userId: string },
  ) {
    await this.typingService.stopTyping(data);
  }

  @SubscribeMessage('mark_as_read')
  async handleMarkAsRead(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    data: {
      conversationId: string;
      userId: string;
      userType: string;
      messageIds?: string[];
    },
  ) {
    await this.messageService.markAsRead({
      conversationId: data.conversationId,
      userId: data.userId,
      userType: data.userType as ParticipantType,
      messageIds: data.messageIds,
    });
  }

  private handleMessageSent(data: { message: any; conversationId: string }) {
    if (!this.server) return;
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('new_message', { message: data.message });
  }

  private handleMessageEdited(data: { message: any; conversationId: string }) {
    if (!this.server) return;
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('message_edited', { message: data.message });
  }

  private handleMessageDeleted(data: {
    messageId: string;
    conversationId: string;
  }) {
    if (!this.server) return;
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('message_deleted', { messageId: data.messageId });
  }

  private handleMessagesRead(data: {
    conversationId: string;
    userId: string;
    messageIds: string[];
  }) {
    if (!this.server) return;
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('messages_read', {
        userId: data.userId,
        messageIds: data.messageIds,
      });
  }

  private handleTypingStarted(data: {
    conversationId: string;
    userId: string;
    userName?: string;
  }) {
    if (!this.server) return;
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('typing_started', {
        userId: data.userId,
        userName: data.userName,
      });
  }

  private handleTypingStopped(data: {
    conversationId: string;
    userId: string;
  }) {
    if (!this.server) return;
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('typing_stopped', { userId: data.userId });
  }

  private handleUserMentioned(data: {
    userId: string;
    conversationId: string;
    messageId: string;
    mentionedBy: string;
    senderName?: string;
    messagePreview: string;
  }) {
    if (!this.server) return;
    this.server.to(`user:${data.userId}`).emit('mentioned', {
      conversationId: data.conversationId,
      messageId: data.messageId,
      mentionedBy: data.mentionedBy,
      senderName: data.senderName || data.mentionedBy,
      messagePreview: data.messagePreview,
    });
  }

  private extractTokenFromCookies(client: Socket): string | null {
    const cookieHeader = client.handshake.headers?.cookie;
    if (!cookieHeader) return null;
    const match = cookieHeader.match(/access_token=([^;]+)/);
    return match ? match[1] : null;
  }
}
