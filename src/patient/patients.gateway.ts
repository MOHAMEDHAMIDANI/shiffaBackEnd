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
import { DataSource } from 'typeorm';

import { PatientAccessService } from './patient-access.service';

export interface PatientEventPayload {
  patientId?: string;
  clinicId?: string;
  branchId?: string;
  doctorId?: string;
  documentId?: string;
  patientName?: string;
  hasAccount?: boolean;
  actorUserId?: string;
  [key: string]: unknown;
}

@WebSocketGateway({
  namespace: '/patients',
  cors: {
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3001',
    credentials: true,
  },
})
export class PatientsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(PatientsGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  private isUuid(id?: string): boolean {
    if (!id || typeof id !== 'string') return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  }

  private parseCookie(cookieHeader: string, key: string): string | null {
    const match = cookieHeader
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${key}=`));
    return match ? match.split('=').slice(1).join('=') : null;
  }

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

  async handleConnection(client: Socket): Promise<void> {
    // 1. Origin verification to prevent cross-site socket hijack
    const origin = client.handshake.headers?.origin;
    const allowedOrigin =
      this.configService.get<string>('FRONTEND_URL') ??
      process.env.FRONTEND_URL ??
      'http://localhost:3001';
    const allowedOrigins = allowedOrigin.split(',').map((o) => o.trim());
    if (origin && !allowedOrigins.includes(origin)) {
      this.logger.warn(
        `[${client.id}] PatientsGateway: Rejected connection from unauthorized origin: ${origin}`,
      );
      client.disconnect(true);
      return;
    }

    // 2. Token authentication
    const token = this.extractToken(client);
    if (!token) {
      this.logger.warn(`[${client.id}] PatientsGateway: Rejected — no token`);
      client.disconnect(true);
      return;
    }

    try {
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      client.data.userId = payload.sub;
      client.data.role = payload.role;
      client.data.activeRole = payload.activeRole;
      client.data.activeFacilityId = payload.activeFacilityId;
      client.data.doctorId = payload.doctorId;
      client.data.payload = payload;
      client.join(`user:${payload.sub}`);

      this.logger.log(
        `[${client.id}] PatientsGateway: Connected — userId=${payload.sub} role=${payload.role}`,
      );
    } catch (err: any) {
      this.logger.warn(`[${client.id}] PatientsGateway: JWT failed or expired: ${err.message}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(
      `[${client.id}] PatientsGateway: Disconnected — userId=${client.data?.userId ?? 'unknown'}`,
    );
  }

  @SubscribeMessage('ping')
  handlePing(@MessageBody() data: any, @ConnectedSocket() client: Socket): void {
    client.emit('pong', data ?? { ok: true });
  }

  private async canJoin(client: Socket, check: () => Promise<boolean>): Promise<boolean> {
    if (['ADMIN', 'SUPER_ADMIN'].includes(client.data?.role)) return true;
    if (!this.dataSource) return false;
    try {
      return await check();
    } catch (e: any) {
      this.logger.warn(`[${client.id}] PatientsGateway: Join check failed: ${e.message}`);
      return false;
    }
  }

  @SubscribeMessage('join-clinic')
  async handleJoinClinic(
    @MessageBody() data: { clinicId: string },
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    if (!data?.clinicId || !client.data?.userId) {
      return;
    }
    if (!this.isUuid(data.clinicId)) {
      client.emit('error', { message: 'Invalid clinicId UUID format' });
      return;
    }

    const ok = await this.canJoin(client, async () => {
      return this.verifyClinicAffiliation(client.data.userId, data.clinicId);
    });

    if (!ok) {
      this.logger.warn(
        `[${client.id}] PatientsGateway: Unauthorized join-clinic attempt by user ${client.data.userId} for clinic ${data.clinicId}`,
      );
      client.emit('error', { message: 'Unauthorized to join clinic room' });
      return;
    }

    client.join(`clinic:${data.clinicId}`);
    this.logger.log(
      `[${client.id}] PatientsGateway: User ${client.data.userId} joined clinic room: clinic:${data.clinicId}`,
    );
  }

  @SubscribeMessage('leave-clinic')
  handleLeaveClinic(
    @MessageBody() data: { clinicId: string },
    @ConnectedSocket() client: Socket,
  ): void {
    if (data?.clinicId) {
      client.leave(`clinic:${data.clinicId}`);
    }
  }

  @SubscribeMessage('join-doctor')
  async handleJoinDoctor(
    @MessageBody() data: { doctorId: string },
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    if (!data?.doctorId || !client.data?.userId) {
      return;
    }
    if (!this.isUuid(data.doctorId)) {
      client.emit('error', { message: 'Invalid doctorId UUID format' });
      return;
    }

    const ok = await this.canJoin(client, async () => {
      if (client.data.doctorId === data.doctorId) return true;
      return this.verifyDoctorAccess(
        client.data.userId,
        data.doctorId,
        client.data.activeFacilityId,
      );
    });

    if (!ok) {
      this.logger.warn(
        `[${client.id}] PatientsGateway: Unauthorized join-doctor attempt by user ${client.data.userId} for doctor ${data.doctorId}`,
      );
      client.emit('error', { message: 'Unauthorized to join doctor room' });
      return;
    }

    client.join(`doctor:${data.doctorId}`);
    this.logger.log(
      `[${client.id}] PatientsGateway: User ${client.data.userId} joined doctor room: doctor:${data.doctorId}`,
    );
  }

  @SubscribeMessage('leave-doctor')
  handleLeaveDoctor(
    @MessageBody() data: { doctorId: string },
    @ConnectedSocket() client: Socket,
  ): void {
    if (data?.doctorId) {
      client.leave(`doctor:${data.doctorId}`);
    }
  }

  @SubscribeMessage('join-branch')
  async handleJoinBranch(
    @MessageBody() data: { branchId: string },
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    if (!data?.branchId || !client.data?.userId) {
      return;
    }
    if (!this.isUuid(data.branchId)) {
      client.emit('error', { message: 'Invalid branchId UUID format' });
      return;
    }

    const ok = await this.canJoin(client, async () => {
      return this.verifyBranchAccess(client.data.userId, data.branchId);
    });

    if (!ok) {
      this.logger.warn(
        `[${client.id}] PatientsGateway: Unauthorized join-branch attempt by user ${client.data.userId} for branch ${data.branchId}`,
      );
      client.emit('error', { message: 'Unauthorized to join branch room' });
      return;
    }

    client.join(`branch:${data.branchId}`);
    this.logger.log(
      `[${client.id}] PatientsGateway: User ${client.data.userId} joined branch room: branch:${data.branchId}`,
    );
  }

  @SubscribeMessage('leave-branch')
  handleLeaveBranch(
    @MessageBody() data: { branchId: string },
    @ConnectedSocket() client: Socket,
  ): void {
    if (data?.branchId) {
      client.leave(`branch:${data.branchId}`);
    }
  }

  @SubscribeMessage('join-patient')
  async handleJoinPatient(
    @MessageBody() data: { patientId: string },
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    if (!data?.patientId || !client.data?.userId) {
      return;
    }
    if (!this.isUuid(data.patientId)) {
      client.emit('error', { message: 'Invalid patientId UUID format' });
      return;
    }

    const ok = await this.canJoin(client, async () => {
      return this.verifyPatientAccess(client.data.userId, data.patientId);
    });

    if (!ok) {
      this.logger.warn(
        `[${client.id}] PatientsGateway: Unauthorized join-patient attempt by user ${client.data.userId} for patient ${data.patientId}`,
      );
      client.emit('error', { message: 'Unauthorized to join patient room' });
      return;
    }

    client.join(`patient:${data.patientId}`);
    this.logger.log(
      `[${client.id}] PatientsGateway: User ${client.data.userId} joined patient room: patient:${data.patientId}`,
    );
  }

  @SubscribeMessage('leave-patient')
  handleLeavePatient(
    @MessageBody() data: { patientId: string },
    @ConnectedSocket() client: Socket,
  ): void {
    if (data?.patientId) {
      client.leave(`patient:${data.patientId}`);
    }
  }

  private async verifyClinicAffiliation(userId: string, clinicId: string): Promise<boolean> {
    if (!this.patientAccessService) return false;
    return this.patientAccessService.canAccessClinic({ sub: userId }, clinicId);
  }

  private async verifyDoctorAccess(
    userId: string,
    doctorId: string,
    activeFacilityId?: string,
  ): Promise<boolean> {
    if (!this.patientAccessService) return false;
    return this.patientAccessService.canAccessDoctorPatients({ sub: userId }, doctorId);
  }

  private async verifyBranchAccess(userId: string, branchId: string): Promise<boolean> {
    if (!this.patientAccessService) return false;
    return this.patientAccessService.canAccessClinic({ sub: userId }, branchId);
  }

  private async verifyPatientAccess(userId: string, patientId: string): Promise<boolean> {
    if (!this.patientAccessService) return false;
    return this.patientAccessService.canReadPatient({ sub: userId }, patientId);
  }

  emitPatientEvent(event: string, payload: PatientEventPayload): void {
    try {
      if (!this.server) {
        this.logger.warn(`[PatientsGateway] Server not ready, skipping: ${event}`);
        return;
      }

      // Keep payload small: only identifiers and basic type
      const sanitizedPayload: PatientEventPayload = {
        patientId: payload.patientId,
        clinicId: payload.clinicId,
        branchId: payload.branchId,
        doctorId: payload.doctorId,
        documentId: payload.documentId,
        patientName: payload.patientName,
        hasAccount: payload.hasAccount,
        actorUserId: payload.actorUserId,
      };

      const rooms = [
        payload.clinicId && `clinic:${payload.clinicId}`,
        payload.branchId && `branch:${payload.branchId}`,
        payload.doctorId && `doctor:${payload.doctorId}`,
        payload.patientId && `patient:${payload.patientId}`,
      ].filter(Boolean) as string[];

      if (rooms.length > 0) {
        this.server.to(rooms).emit(event, sanitizedPayload);
      }
    } catch (err: any) {
      this.logger.error(`[PatientsGateway] Error emitting event ${event}: ${err?.message}`);
    }
  }
}
