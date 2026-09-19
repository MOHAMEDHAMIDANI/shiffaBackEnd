import { Logger } from '@nestjs/common';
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
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

@WebSocketGateway({
  namespace: '/queue',
})
export class QueueGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(QueueGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      let token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace('Bearer ', '');

      if (!token && client.handshake.headers.cookie) {
        // Robust cookie parser
        const cookies = client.handshake.headers.cookie.split(';').reduce(
          (acc, c) => {
            const [key, val] = c.trim().split('=');
            if (key && val) acc[key] = val;
            return acc;
          },
          {} as Record<string, string>,
        );
        token = cookies['access_token'];
      }

      if (!token) {
        if (client.handshake.query.ticketId) {
          // Public ticket tracking bypass
          client.data.isPublic = true;
          const ticketId = client.handshake.query.ticketId as string;
          client.join(`ticket:${ticketId}`);
          this.logger.log(`Public client connected for ticket ${ticketId}`);
          return;
        }
        if (client.handshake.query.branchId) {
          client.data.isPublic = true;
          const branchId = client.handshake.query.branchId as string;
          client.join(`branch-queue:${branchId}`);
          client.join(`display:${branchId}`);
          this.logger.log(
            `Public client connected for display branch ${branchId}`,
          );
          return;
        }
        this.logger.warn(`Queue client ${client.id} connected without token`);
        client.disconnect(true);
        return;
      }

      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      client.data.userId = payload.sub;
      client.data.role = payload.role;
    } catch (error) {
      if (client.handshake.query.ticketId) {
        // Public ticket tracking bypass
        client.data.isPublic = true;
        const ticketId = client.handshake.query.ticketId as string;
        client.join(`ticket:${ticketId}`);
        this.logger.log(`Public client connected for ticket ${ticketId}`);
        return;
      }
      if (client.handshake.query.branchId) {
        client.data.isPublic = true;
        const branchId = client.handshake.query.branchId as string;
        client.join(`branch-queue:${branchId}`);
        client.join(`display:${branchId}`);
        this.logger.log(
          `Public client connected for display branch ${branchId}`,
        );
        return;
      }
      this.logger.warn(`Queue client ${client.id} failed JWT verification`);
      client.disconnect(true);
      return;
    }

    const { sessionId, branchId, ticketId } = client.handshake.query;
    if (sessionId) client.join(`queue:${sessionId}`);
    if (branchId) {
      client.join(`branch-queue:${branchId}`);
      client.join(`display:${branchId}`);
    }
    if (ticketId) client.join(`ticket:${ticketId}`);
    this.logger.log(
      `Queue client connected ${client.id} rooms=${[...client.rooms].join(',')}`,
    );
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Queue client disconnected ${client.id}`);
  }

  @SubscribeMessage('joinRoom')
  handleJoinRoom(
    @MessageBody() data: { room: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (data?.room) {
      client.join(data.room);
      client.emit('roomJoined', { room: data.room });
    }
  }

  @SubscribeMessage('leaveRoom')
  handleLeaveRoom(
    @MessageBody() data: { room: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (data?.room) {
      client.leave(data.room);
      client.emit('roomLeft', { room: data.room });
    }
  }

  @SubscribeMessage('ping')
  handlePing(@MessageBody() data: any, @ConnectedSocket() client: Socket) {
    client.emit('pong', data ?? { ok: true });
  }

  // ==================== Emit Methods ====================

  emitQueueUpdate(sessionId: string, data: any) {
    this.server.to(`queue:${sessionId}`).emit('queue:updated', data);
  }

  emitTicketCalled(sessionId: string, branchId: string, data: any) {
    this.server.to(`queue:${sessionId}`).emit('ticket:called', data);
    this.server.to(`branch-queue:${branchId}`).emit('ticket:called', data);
    this.server.to(`display:${branchId}`).emit('ticket:called', data);

    // Also emit to specific ticket room if ticketId provided
    if (data.ticketId) {
      this.server.to(`ticket:${data.ticketId}`).emit('ticket:called', data);
    }
  }

  emitTicketStatusChanged(sessionId: string, branchId: string, data: any) {
    this.server.to(`queue:${sessionId}`).emit('ticket:statusChanged', data);
    this.server
      .to(`branch-queue:${branchId}`)
      .emit('ticket:statusChanged', data);
    this.server.to(`display:${branchId}`).emit('ticket:statusChanged', data);

    if (data.ticketId) {
      this.server
        .to(`ticket:${data.ticketId}`)
        .emit('ticket:statusChanged', data);
    }
  }

  emitPositionUpdate(ticketId: string, data: any) {
    this.server.to(`ticket:${ticketId}`).emit('position:updated', data);
  }

  emitSessionStatusChanged(sessionId: string, branchId: string, data: any) {
    this.server
      .to(`queue:${sessionId}`)
      .emit('queue:sessionStatusChanged', data);
    this.server
      .to(`branch-queue:${branchId}`)
      .emit('queue:sessionStatusChanged', data);
    this.server
      .to(`display:${branchId}`)
      .emit('queue:sessionStatusChanged', data);
  }

  emitQueueEvent(event: string, payload: any) {
    if (!this.server) return;

    // Route to appropriate rooms based on payload
    if (payload.sessionId) {
      this.server.to(`queue:${payload.sessionId}`).emit(event, payload);
    }
    if (payload.branchId) {
      this.server.to(`branch-queue:${payload.branchId}`).emit(event, payload);
      this.server.to(`display:${payload.branchId}`).emit(event, payload);
    }
    if (payload.ticketId) {
      this.server.to(`ticket:${payload.ticketId}`).emit(event, payload);
    }
  }
}
