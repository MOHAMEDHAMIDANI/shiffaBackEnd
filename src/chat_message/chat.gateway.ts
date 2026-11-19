import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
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
  namespace: '/chat',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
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
      let token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace('Bearer ', '');

      // Fallback: try to get from cookies (important for httpOnly flows)
      if (!token && client.handshake.headers?.cookie) {
        token = this.extractTokenFromCookies(client);
      }

      if (!token) {
        this.logger.warn(`Chat client ${client.id} connected without token`);
        client.disconnect(true);
        return;
      }

      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      const userId = payload.sub;
      if (!userId) {
        this.logger.warn(`Chat client ${client.id} token missing sub`);
        client.disconnect(true);
        return;
      }

      const userType =
        client.handshake.auth?.userType || payload.role || 'PATIENT';

      client.data.userId = userId;
      client.data.userType = userType;

      // Always join user's personal room for direct events, mentions, and notifications
      client.join(`user:${userId}`);

      // Join all active conversations this user is part of
      const conversationIds =
        await this.conversationService.getUserActiveConversationIds(userId);

      conversationIds.forEach((convId) => {
        client.join(`conversation:${convId}`);
      });

      this.logger.log(
        `Chat client ${client.id} connected (user: ${userId}, joined ${conversationIds.length} conversations)`,
      );
    } catch (error) {
      this.logger.warn(
        `Chat client ${client.id} auth failed: ${error.message}`,
      );
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Chat client ${client.id} disconnected`);
  }

  @SubscribeMessage('join_conversation')
  async handleJoinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId?: string } | string,
  ) {
    const conversationId =
      typeof data === 'string' ? data : data?.conversationId;
    // Members only: joining a room means receiving every message in it.
    if (conversationId && client.data.userId && (await this.conversationService.isMember(conversationId, client.data.userId))) {
      client.join(`conversation:${conversationId}`);
    }
  }

  @SubscribeMessage('leave_conversation')
  async handleLeaveConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId?: string } | string,
  ) {
    const conversationId =
      typeof data === 'string' ? data : data?.conversationId;
    if (conversationId) {
      client.leave(`conversation:${conversationId}`);
    }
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
    const userId = client.data.userId;
    if (!userId || !data?.conversationId) return;
    if (!(await this.conversationService.isMember(data.conversationId, userId))) return;
    await this.typingService.startTyping({ ...data, userId });
  }

  @SubscribeMessage('typing_stop')
  async handleTypingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; userId: string },
  ) {
    const userId = client.data.userId;
    if (!userId || !data?.conversationId) return;
    await this.typingService.stopTyping({ ...data, userId });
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
    const userId = client.data.userId;
    if (!userId || !data?.conversationId) return;
    await this.messageService
      .markAsRead({
        conversationId: data.conversationId,
        userId,
        userType: undefined as any,
        messageIds: data.messageIds,
      })
      .catch(() => undefined);
  }

  private async handleMessageSent(data: {
    message: any;
    conversationId: string;
  }) {
    if (!this.server) return;
    try {
      const participantIds =
        await this.conversationService.getConversationParticipantIds(
          data.conversationId,
        );

      // Chained .to() broadcasts to the union of rooms and socket.io sends at most once per client
      let emitter = this.server.to(`conversation:${data.conversationId}`);
      for (const pId of participantIds) {
        emitter = emitter.to(`user:${pId}`);
      }
      emitter.emit('new_message', { message: data.message });
    } catch (e) {
      this.server
        .to(`conversation:${data.conversationId}`)
        .emit('new_message', { message: data.message });
    }
  }

  private async handleMessageEdited(data: {
    message: any;
    conversationId: string;
  }) {
    if (!this.server) return;
    try {
      const participantIds =
        await this.conversationService.getConversationParticipantIds(
          data.conversationId,
        );

      let emitter = this.server.to(`conversation:${data.conversationId}`);
      for (const pId of participantIds) {
        emitter = emitter.to(`user:${pId}`);
      }
      emitter.emit('message_edited', { message: data.message });
    } catch {
      this.server
        .to(`conversation:${data.conversationId}`)
        .emit('message_edited', { message: data.message });
    }
  }

  private async handleMessageDeleted(data: {
    messageId: string;
    conversationId: string;
  }) {
    if (!this.server) return;
    try {
      const participantIds =
        await this.conversationService.getConversationParticipantIds(
          data.conversationId,
        );

      let emitter = this.server.to(`conversation:${data.conversationId}`);
      for (const pId of participantIds) {
        emitter = emitter.to(`user:${pId}`);
      }
      emitter.emit('message_deleted', {
        messageId: data.messageId,
        conversationId: data.conversationId,
      });
    } catch {
      this.server
        .to(`conversation:${data.conversationId}`)
        .emit('message_deleted', {
          messageId: data.messageId,
          conversationId: data.conversationId,
        });
    }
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
        conversationId: data.conversationId,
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
        conversationId: data.conversationId,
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
      .emit('typing_stopped', {
        conversationId: data.conversationId,
        userId: data.userId,
      });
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
    const cookies = cookieHeader.split(';').reduce(
      (acc, c) => {
        const [key, val] = c.trim().split('=');
        if (key && val) acc[key] = val;
        return acc;
      },
      {} as Record<string, string>,
    );
    return cookies['access_token'] || null;
  }
}
