import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuthGuard } from '../auth/auth.guard';
import { ConversationService, InboxScope } from './conversation.service';
import { ParticipantRole, ParticipantType } from 'src/common/enum/all.enum';

/**
 * Conversations. The caller is ALWAYS the authenticated user (req.user.sub);
 * userId / createdBy fields sent by older clients are ignored.
 *
 * Inbox scopes:
 *   pro     → every conversation where I act as doctor / manager / staff
 *             (one merged inbox, whatever portal I'm in)
 *   patient → conversations where I am the patient
 *   all     → both
 */
@Controller('conversations')
@UseGuards(AuthGuard)
export class ConversationController {
  constructor(
    private readonly conversationService: ConversationService,
    private readonly dataSource: DataSource,
  ) {}

  private me(req: Request): string {
    const id = (req as any).user?.sub;
    if (!id) throw new ForbiddenException('Not authenticated');
    return id;
  }

  private async managesClinicOfDoctorOrIsAdmin(req: Request): Promise<boolean> {
    const role = (req as any).user?.activeRole || (req as any).user?.role;
    return ['CLINIC_OWNER', 'CLINIC_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'PHARMACY_OWNER', 'RADIOLOGY_OWNER', 'LAB_OWNER'].includes(role);
  }

  @Get()
  async getUserConversations(
    @Req() req: Request,
    @Query('scope') scope?: InboxScope,
    @Query('userType') userType?: ParticipantType,
  ) {
    return this.conversationService.getUserConversations(this.me(req), scope || userType || 'all');
  }

  @Get('unread-count')
  async unreadCount(@Req() req: Request, @Query('scope') scope?: InboxScope) {
    return { count: await this.conversationService.unreadTotal(this.me(req), scope || 'pro') };
  }

  @Post('clinic-staff')
  async createClinicStaffChat(@Req() req: Request, @Body() dto: { clinicId: string }) {
    if (!dto?.clinicId) throw new BadRequestException('clinicId is required');
    const me = this.me(req);
    const ok: any[] = await this.dataSource.query(
      `SELECT 1 FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1 AND co.user_id = $2
       UNION SELECT 1 FROM clinic_staff WHERE clinic_id = $1 AND user_id = $2 AND status = 'ACTIVE' AND role = 'CLINIC_ADMIN'
       UNION SELECT 1 FROM facility_ownership WHERE clinic_id = $1 AND user_id = $2 LIMIT 1`,
      [dto.clinicId, me],
    );
    if (!ok.length) throw new ForbiddenException('Only the clinic managers can create its group');
    return this.conversationService.createClinicStaffChat({ clinicId: dto.clinicId, createdBy: me });
  }

  @Post('branch-staff')
  async createBranchStaffChat(@Req() req: Request, @Body() dto: { branchId: string }) {
    if (!dto?.branchId) throw new BadRequestException('branchId is required');
    const me = this.me(req);
    const ok: any[] = await this.dataSource.query(
      `SELECT 1 FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id JOIN clinic_owner co ON co.id = c.owner_id
       WHERE b.id = $1 AND co.user_id = $2
       UNION SELECT 1 FROM clinic_branch b JOIN clinic_staff s ON s.clinic_id = b.clinic_id
       WHERE b.id = $1 AND s.user_id = $2 AND s.status = 'ACTIVE' AND s.role = 'CLINIC_ADMIN' LIMIT 1`,
      [dto.branchId, me],
    );
    if (!ok.length) throw new ForbiddenException('Only the clinic managers can create a branch group');
    return this.conversationService.createBranchStaffChat({ branchId: dto.branchId, createdBy: me });
  }

  /** Patient ↔ doctor (user ids). The caller must be one of them, or a manager. */
  @Post('patient-doctor')
  async getOrCreatePatientDoctorChat(@Req() req: Request, @Body() dto: { patientId: string; doctorId: string }) {
    if (!dto?.patientId || !dto?.doctorId) throw new BadRequestException('patientId and doctorId are required');
    const me = this.me(req);
    if (me !== dto.patientId && me !== dto.doctorId && !(await this.managesClinicOfDoctorOrIsAdmin(req))) {
      throw new ForbiddenException('You are not part of this conversation');
    }
    // The patient opening a chat with a doctor who doesn't follow him = a request.
    if (me === dto.patientId) return this.conversationService.requestPatientDoctorChat(me, dto.doctorId);
    return this.conversationService.ensurePatientDoctorPair(dto.patientId, dto.doctorId, me);
  }

  /**
   * Patient → doctor "request a chat". Followed patients get an active
   * conversation; others a pending request (one message) the doctor accepts.
   */
  @Post('request')
  async requestChat(@Req() req: Request, @Body() dto: { doctorUserId: string }) {
    if (!dto?.doctorUserId) throw new BadRequestException('doctorUserId is required');
    const me = this.me(req);
    if (me === dto.doctorUserId) throw new BadRequestException('You cannot message yourself');
    return this.conversationService.requestPatientDoctorChat(me, dto.doctorUserId);
  }

  @Post(':id/accept')
  async acceptRequest(@Req() req: Request, @Param('id') id: string) {
    return this.conversationService.respondToChatRequest(id, this.me(req), true);
  }

  @Post(':id/decline')
  async declineRequest(@Req() req: Request, @Param('id') id: string) {
    return this.conversationService.respondToChatRequest(id, this.me(req), false);
  }

  /** Doctor ↔ doctor: coworkers or the Shiffa network. */
  @Post('doctor-doctor')
  async getOrCreateDoctorDoctorChat(@Req() req: Request, @Body() dto: { otherUserId: string }) {
    if (!dto?.otherUserId) throw new BadRequestException('otherUserId is required');
    const me = this.me(req);
    const both: any[] = await this.dataSource.query(`SELECT user_id FROM doctor WHERE user_id = ANY($1)`, [[me, dto.otherUserId]]);
    if (both.length < 2) throw new BadRequestException('Doctor-to-doctor chat needs two doctors');
    return this.conversationService.getOrCreateDoctorDoctorConversation(me, dto.otherUserId, me);
  }

  @Post('clinic-doctor')
  async getOrCreateClinicDoctorChat(@Req() req: Request, @Body() dto: { doctorUserId: string }) {
    if (!dto?.doctorUserId) throw new BadRequestException('doctorUserId is required');
    const me = this.me(req);
    return this.conversationService.getOrCreateClinicDoctorConversation(me, dto.doctorUserId, me);
  }

  @Post('clinic-patient')
  async getOrCreateClinicPatientChat(@Req() req: Request, @Body() dto: { patientUserId: string }) {
    if (!dto?.patientUserId) throw new BadRequestException('patientUserId is required');
    const me = this.me(req);
    return this.conversationService.getOrCreateClinicPatientConversation(me, dto.patientUserId, me);
  }

  @Post('clinic-staff-1on1')
  async getOrCreateClinicStaff1on1Chat(@Req() req: Request, @Body() dto: { staffUserId: string }) {
    if (!dto?.staffUserId) throw new BadRequestException('staffUserId is required');
    const me = this.me(req);
    return this.conversationService.getOrCreateClinicStaff1on1Conversation(me, dto.staffUserId, me);
  }

  @Get(':id')
  async getConversation(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    await this.conversationService.assertMember(id, this.me(req));
    return this.conversationService.getConversation(id);
  }

  /** Only owners / admins of a group may add people. */
  @Post(':id/participants')
  async addParticipant(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) conversationId: string,
    @Body() dto: { participantId: string; participantType: ParticipantType; role?: ParticipantRole; canLeave?: boolean },
  ) {
    if (!dto?.participantId || !dto?.participantType) {
      throw new BadRequestException('participantId and participantType are required');
    }
    const mine = await this.conversationService.assertMember(conversationId, this.me(req));
    if (![ParticipantRole.OWNER, ParticipantRole.ADMIN].includes(mine.role as ParticipantRole)) {
      throw new ForbiddenException('Only the group owner or admins can add members');
    }
    return this.conversationService.addParticipant({
      conversationId,
      participantId: dto.participantId,
      participantType: dto.participantType,
      // Nobody grants more than MEMBER/ADMIN through this endpoint.
      role: dto.role === ParticipantRole.ADMIN ? ParticipantRole.ADMIN : ParticipantRole.MEMBER,
      canLeave: dto.canLeave,
    });
  }

  @Post(':id/pin')
  async togglePin(@Req() req: Request, @Param('id', ParseUUIDPipe) conversationId: string) {
    await this.conversationService.togglePin(conversationId, this.me(req));
    return { success: true };
  }

  @Post(':id/mute')
  async toggleMute(@Req() req: Request, @Param('id', ParseUUIDPipe) conversationId: string, @Body() dto: { muteUntil?: string }) {
    await this.conversationService.toggleMute(conversationId, this.me(req), undefined, dto?.muteUntil ? new Date(dto.muteUntil) : undefined);
    return { success: true };
  }

  @Delete(':id/leave')
  async leaveConversation(@Req() req: Request, @Param('id', ParseUUIDPipe) conversationId: string) {
    await this.conversationService.leaveConversation(conversationId, this.me(req));
    return { success: true };
  }
}
