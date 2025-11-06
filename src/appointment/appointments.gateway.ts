import { Logger } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({ namespace: '/appointments', cors: { origin: '*' } })
export class AppointmentsGateway {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(AppointmentsGateway.name);

  handleConnection(client: Socket) {
    const { userId, doctorId, clinicId } = client.handshake.query as any;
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


