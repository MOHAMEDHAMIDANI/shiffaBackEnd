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
import { ParticipantType } from 'src/common/enum/all.enum';

@WebSocketGateway({
  cors: { origin: '*' },
  namespace: 'chat',
})
export class ChatGateway {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly messageService: MessageService,
    private readonly typingService: TypingIndicatorService,
    private readonly conversationService: ConversationService,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.eventEmitter.on('message.sent', (data) => this.handleMessageSent(data));
    this.eventEmitter.on('message.edited', (data) => this.handleMessageEdited(data));
    this.eventEmitter.on('message.deleted', (data) => this.handleMessageDeleted(data));
    this.eventEmitter.on('messages.read', (data) => this.handleMessagesRead(data));
    this.eventEmitter.on('typing.started', (data) => this.handleTypingStarted(data));
    this.eventEmitter.on('typing.stopped', (data) => this.handleTypingStopped(data));
  }

  async handleConnection(client: Socket) {
    const { userId, userType } = client.handshake.auth || {};
    if (!userId || !userType) {
      client.disconnect(true);
      return;
    }

    const conversations = await this.conversationService.getUserConversations(
      userId,
      userType as ParticipantType,
    );

    conversations.forEach((conv) => {
      client.join(`conversation:${conv.id}`);
    });

    client.join(`user:${userId}`);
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
    @MessageBody() data: { conversationId: string; userId: string; userType: string; userName?: string },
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
    @MessageBody() data: { conversationId: string; userId: string; userType: string; messageIds?: string[] },
  ) {
    await this.messageService.markAsRead({
      conversationId: data.conversationId,
      userId: data.userId,
      userType: data.userType as ParticipantType,
      messageIds: data.messageIds,
    });
  }

  private handleMessageSent(data: { message: any; conversationId: string }) {
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('new_message', { message: data.message });
  }

  private handleMessageEdited(data: { message: any; conversationId: string }) {
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('message_edited', { message: data.message });
  }

  private handleMessageDeleted(data: { messageId: string; conversationId: string }) {
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('message_deleted', { messageId: data.messageId });
  }

  private handleMessagesRead(data: {
    conversationId: string;
    userId: string;
    messageIds: string[];
  }) {
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('messages_read', {
        userId: data.userId,
        messageIds: data.messageIds,
      });
  }

  private handleTypingStarted(data: { conversationId: string; userId: string; userName?: string }) {
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('typing_started', {
        userId: data.userId,
        userName: data.userName,
      });
  }

  private handleTypingStopped(data: { conversationId: string; userId: string }) {
    this.server
      .to(`conversation:${data.conversationId}`)
      .emit('typing_stopped', { userId: data.userId });
  }
}
