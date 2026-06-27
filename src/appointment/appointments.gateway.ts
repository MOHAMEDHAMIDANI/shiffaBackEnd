import { Logger, Injectable } from '@nestjs/common';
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
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface AppointmentEventPayload {
  // The patient's userId
  patientUserId?: string;
  // The doctor's userId (NOT doctorProfileId)
  doctorUserId?: string;
  // Extra context — not used for routing
  appointmentId?: string;
  clinicId?: string;
  branchId?: string;
  [key: string]: unknown;
}

// ─────────────────────────────────────────────
// Gateway
// ─────────────────────────────────────────────

@WebSocketGateway({
  namespace: '/appointments',
  cors: {
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3001',
    credentials: true, // Required — sends httpOnly cookie
  },
})
export class AppointmentsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(AppointmentsGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectRepository(DoctorEntity)
    private readonly doctorRepo: Repository<DoctorEntity>,
  ) {}

  // ════════════════════════════════════════════
  // Helpers
  // ════════════════════════════════════════════

  /**
   * Resolve the doctor's userId from their doctorProfileId.
   * DoctorEntity has a direct `userId` column — one query, no joins needed.
   */
  async resolveDoctorUserId(doctorId: string): Promise<string | null> {
    const doctor = await this.doctorRepo.findOne({
      where: { id: doctorId },
      select: ['id', 'userId'], // 'id' required: TypeORM DISTINCT subquery ORDER BY the PK
    });
    return doctor?.userId ?? null;
  }

  /**
   * Parse a specific key from a raw cookie header string.
   * e.g. "access_token=abc123; theme=dark" → "abc123"
   */
  private parseCookie(cookieHeader: string, key: string): string | null {
    const match = cookieHeader
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${key}=`));
    return match ? match.split('=').slice(1).join('=') : null;
  }

  /**
   * Extract JWT from three sources in priority order:
   *   1. handshake.auth.token  (explicit — useful for mobile/Postman)
   *   2. Authorization header  (Bearer token)
   *   3. httpOnly cookie       (browser — most secure, sent via withCredentials)
   */
  private extractToken(client: Socket): string | null {
    if (client.handshake.auth?.token) {
      return client.handshake.auth.token;
    }

    const authHeader = client.handshake.headers?.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.replace('Bearer ', '');
    }

    const cookieHeader = client.handshake.headers?.cookie;
    if (cookieHeader) {
      const cookieName =
        this.configService.get<string>('ACCESS_TOKEN_COOKIE_NAME') ??
        'access_token';
      return this.parseCookie(cookieHeader, cookieName);
    }

    return null;
  }

  // ════════════════════════════════════════════
  // Connection lifecycle
  // ════════════════════════════════════════════

  async handleConnection(client: Socket): Promise<void> {
    const token = this.extractToken(client);

    if (!token) {
      this.logger.warn(`[${client.id}] Rejected — no token`);
      client.disconnect(true);
      return;
    }

    try {
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      // Store verified identity on the socket
      client.data.userId = payload.sub;
      client.data.role = payload.role;

      // Every user joins their own room by userId
      // Patients, doctors, and clinic owners all use the same pattern: user:<userId>
      client.join(`user:${payload.sub}`);

      this.logger.log(
        `[${client.id}] Connected — userId=${payload.sub} role=${payload.role}`,
      );
    } catch (err) {
      this.logger.warn(`[${client.id}] Rejected — JWT failed: ${err.message}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(
      `[${client.id}] Disconnected — userId=${client.data?.userId ?? 'unknown'}`,
    );
  }

  // ════════════════════════════════════════════
  // Message handlers
  // ════════════════════════════════════════════

  @SubscribeMessage('ping')
  handlePing(
    @MessageBody() data: any,
    @ConnectedSocket() client: Socket,
  ): void {
    client.emit('pong', data ?? { ok: true });
  }

  @SubscribeMessage('join-clinic')
  handleJoinClinic(
    @MessageBody() data: { clinicId: string },
    @ConnectedSocket() client: Socket,
  ): void {
    if (data.clinicId) {
      client.join(`clinic:${data.clinicId}`);
      this.logger.log(
        `[${client.id}] Joined clinic room: clinic:${data.clinicId}`,
      );
    }
  }

  @SubscribeMessage('join-doctor')
  handleJoinDoctor(
    @MessageBody() data: { doctorId: string },
    @ConnectedSocket() client: Socket,
  ): void {
    if (data.doctorId) {
      client.join(`doctor:${data.doctorId}`);
      this.logger.log(
        `[${client.id}] Joined doctor room: doctor:${data.doctorId}`,
      );
    }
  }

  // ════════════════════════════════════════════
  // Core emit
  // ════════════════════════════════════════════

  async emitAppointmentEvent(
    event: string,
    payload: AppointmentEventPayload,
  ): Promise<void> {
    if (!this.server) {
      this.logger.warn(`[Gateway] Server not ready, skipping: ${event}`);
      return;
    }

    let emitted = false;

    // 1. Direct user routing
    if (payload.patientUserId) {
      this.server.to(`user:${payload.patientUserId}`).emit(event, payload);
      emitted = true;
    }
    if (payload.doctorUserId) {
      this.server.to(`user:${payload.doctorUserId}`).emit(event, payload);
      emitted = true;
    }

    // 2. Room-based routing (for clinics/staff)
    if (payload.clinicId) {
      this.server.to(`clinic:${payload.clinicId}`).emit(event, payload);
      emitted = true;
    }
    if (payload.doctorId) {
      this.server.to(`doctor:${payload.doctorId}`).emit(event, payload);
      emitted = true;
    }

    if (!emitted) {
      this.logger.warn(
        `[Gateway] No target for event "${event}" — payload missing IDs`,
      );
    }
  }

  // ════════════════════════════════════════════
  // Convenience wrappers
  // Call these from AppointmentService.
  // Pass doctorId (profile ID) — the gateway resolves the userId internally.
  // ════════════════════════════════════════════

  async emitAppointmentBooked(opts: {
    patientUserId: string;
    doctorId: string;
    appointmentId: string;
    clinicId?: string;
    branchId?: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('appointment:booked', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitAppointmentCancelled(opts: {
    patientUserId: string;
    doctorId: string;
    appointmentId: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('appointment:cancelled', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitAppointmentRescheduled(opts: {
    patientUserId: string;
    doctorId: string;
    appointmentId: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('appointment:rescheduled', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitAppointmentCompleted(opts: {
    patientUserId: string;
    doctorId: string;
    appointmentId: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('appointment:completed', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitAppointmentNoShow(opts: {
    patientUserId: string;
    doctorId: string;
    appointmentId: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('appointment:no_show', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitSlotBlocked(opts: {
    doctorId: string;
    clinicId?: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('slot:blocked', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitSlotUnblocked(opts: {
    doctorId: string;
    clinicId?: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('slot:unblocked', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }

  async emitAvailabilityUpdated(opts: {
    doctorId: string;
    clinicId?: string;
    [key: string]: unknown;
  }): Promise<void> {
    const doctorUserId = await this.resolveDoctorUserId(opts.doctorId);
    await this.emitAppointmentEvent('availability:updated', {
      ...opts,
      doctorUserId: doctorUserId ?? undefined,
    });
  }
}
