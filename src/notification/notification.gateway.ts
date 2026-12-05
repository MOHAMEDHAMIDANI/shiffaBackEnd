import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  namespace: '/notifications',
})
export class NotificationGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(NotificationGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      let token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace('Bearer ', '');

      // Fallback: try to get from cookies (important for httpOnly flows)
      if (!token && client.handshake.headers.cookie) {
        const cookies = client.handshake.headers.cookie.split(';').reduce(
          (acc, c) => {
            const [key, val] = c.trim().split('=');
            acc[key] = val;
            return acc;
          },
          {} as Record<string, string>,
        );
        token = cookies['access_token'];
      }

      if (!token) {
        this.logger.warn(`Client ${client.id} connected without token`);
        client.disconnect();
        return;
      }

      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      const userId = payload.sub;
      client.data.userId = userId;

      // Join user-specific room
      client.join(`user:${userId}`);
      // Platform admins also get live refreshes of the admin portal (new applications…)
      if (payload.role === 'ADMIN' || payload.role === 'SUPER_ADMIN') client.join('admins');

      this.logger.log(
        `Notification client connected: ${client.id} (user: ${userId})`,
      );
    } catch (error) {
      this.logger.warn(`Client ${client.id} auth failed: ${error.message}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(
      `Notification client disconnected: ${client.id} (user: ${client.data?.userId})`,
    );
  }

  /**
   * Emit a notification event to a specific user via WebSocket.
   */
  emitToUser(userId: string, event: string, data: any) {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit(event, data);
  }

  /** Tell every connected platform admin that something changed (lists / badges to reload). */
  emitToAdmins(event: string, data: any) {
    if (!this.server) return;
    this.server.to('admins').emit(event, data);
  }

  /**
   * Emit unread count update to a user.
   */
  emitUnreadCount(userId: string, count: number) {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit('notification:count', { count });
  }

  @SubscribeMessage('markRead')
  async handleMarkRead(
    @MessageBody() data: { notificationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    // Acknowledge receipt — actual marking handled via REST controller
    client.emit('notification:readAck', {
      notificationId: data.notificationId,
      success: true,
    });
  }

  @SubscribeMessage('ping')
  handlePing(@MessageBody() data: any, @ConnectedSocket() client: Socket) {
    client.emit('pong', data ?? { ok: true });
  }
}
