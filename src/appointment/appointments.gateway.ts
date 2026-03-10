import { Logger } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

@WebSocketGateway({
  namespace: '/appointments',
})
export class AppointmentsGateway {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(AppointmentsGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace('Bearer ', '');

      if (!token) {
        this.logger.warn(`Appointments client ${client.id} connected without token`);
        client.disconnect(true);
        return;
      }

      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      client.data.userId = payload.sub;
      client.data.role = payload.role;
    } catch (error) {
      this.logger.warn(`Appointments client ${client.id} failed JWT verification`);
      client.disconnect(true);
      return;
    }

    const { userId, doctorId, clinicId } = client.handshake.query;
    if (userId) client.join(`user:${userId}`);
    if (doctorId) client.join(`doctor:${doctorId}`);
    if (clinicId) client.join(`clinic:${clinicId}`);
    this.logger.log(`Client connected ${client.id} rooms=${[...client.rooms].join(',')}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected ${client.id}`);
  }

  // Generic echo/testing endpoint
  @SubscribeMessage('ping')
  ping(@MessageBody() data: any, @ConnectedSocket() client: Socket) {
    client.emit('pong', data ?? { ok: true });
  }

  emitAppointmentEvent(event: string, payload: any & { userId?: string; doctorId?: string; clinicId?: string }) {
    if (payload.userId) this.server.to(`user:${payload.userId}`).emit(event, payload);
    if (payload.doctorId) this.server.to(`doctor:${payload.doctorId}`).emit(event, payload);
    if (payload.clinicId) this.server.to(`clinic:${payload.clinicId}`).emit(event, payload);

    this.server.emit(event, payload);
  }
}


