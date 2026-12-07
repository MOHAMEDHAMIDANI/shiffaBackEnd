import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Scope } from 'src/common/scope/scope.decorator';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { ClinicQueueService } from './clinic_queue.service';
import { QueuePriorityService } from './queue_priority.service';
import { QueueAnalyticsService } from './queue_analytics.service';
import { CreateQueueSessionDto } from './dto/create-queue-session.dto';
import { JoinQueueDto, OnlineJoinQueueDto } from './dto/join-queue.dto';
import { TransferTicketDto, HoldTicketDto } from './dto/update-ticket.dto';
import { QueueFilterDto, QueueStatsQueryDto } from './dto/queue-filter.dto';
import {
  CreatePriorityCategoryDto,
  UpdatePriorityCategoryDto,
} from './dto/priority-category.dto';
import { UpdateBranchQueueSettingsDto } from './dto/branch-queue-settings.dto';
import { UpsertDoctorQueueScheduleDto } from './dto/upsert-doctor-queue-schedule.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { Public } from 'src/common/decorators';
import { ForbiddenException } from '@nestjs/common';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@ApiTags('Clinic Queue')
@Controller('clinic-queue')
export class ClinicQueueController {
  constructor(
    private readonly queueService: ClinicQueueService,
    private readonly priorityService: QueuePriorityService,
    private readonly analyticsService: QueueAnalyticsService,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
    private readonly access: PatientAccessService,
  ) {}

  /** Shared-queue routes: caller must work at the facility of the branch. */
  private async assertBranchStaff(req: Request, branchId: string) {
    if (!(await this.access.canAccessClinic(req['user'], branchId))) {
      throw new ForbiddenException('You do not work at this facility');
    }
  }

  private async assertTicketStaff(req: Request, ticketId: string) {
    const t = await this.queueService.getTicket(ticketId);
    if (!t) throw new ForbiddenException('Ticket not found');
    await this.assertBranchStaff(req, t.queueSession?.branchId);
  }

  // ==================== Session Endpoints ====================

  /**
   * Before taking a ticket: the day / hours of the queue the ticket would go
   * to (tonight → next opening) and its live numbers. Read-only.
   */
  @AuthorizedInHandler('public: next ticket number of a branch, no personal data')
  @Get('preview')
  @UseGuards(AuthGuard)
  previewTicket(@Query('branchId') branchId: string, @Query('doctorId') doctorId?: string) {
    if (!branchId) throw new BadRequestException('branchId is required');
    return this.queueService.previewTicket(branchId, doctorId || null);
  }

  @Scope({ kind: 'clinic', in: 'body', key: 'branchId' })
  @Post('session/open')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Open queue for doctor+branch+date' })
  openSession(@Req() req: Request, @Body() dto: CreateQueueSessionDto) {
    return this.queueService.openQueue(dto, req['user'].sub);
  }

  @Scope({ kind: 'queue_session' })
  @Patch('session/:id/pause')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Pause queue session' })
  pauseSession(@Param('id') id: string) {
    return this.queueService.pauseQueue(id);
  }

  @Scope({ kind: 'queue_session' })
  @Patch('session/:id/resume')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Resume queue session' })
  resumeSession(@Param('id') id: string) {
    return this.queueService.resumeQueue(id);
  }

  @Scope({ kind: 'queue_session' })
  @Patch('session/:id/close')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Close queue session' })
  closeSession(@Param('id') id: string) {
    return this.queueService.closeQueue(id);
  }

  @Scope({ kind: 'queue_session' })
  @Get('session/:id')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get session with tickets' })
  getSession(@Param('id') id: string) {
    return this.queueService.getSessionWithTickets(id);
  }

  // Same rule as opening a session: staff / doctors of that branch (no cross-tenant listing).
  @Scope({ kind: 'clinic', in: 'query', key: 'branchId' })
  @Get('sessions')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List sessions (filter by branch/doctor/date)' })
  listSessions(@Query() filters: QueueFilterDto) {
    return this.queueService.listSessions(filters);
  }

  // ==================== Ticket Endpoints ====================

  @Scope({ kind: 'queue_session', in: 'body', key: 'queueSessionId', optional: true }, { kind: 'clinic', in: 'body', key: 'branchId', optional: true })
  @Post('join')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
    role_type.DOCTOR,
  )
  @ApiOperation({ summary: 'Add walk-in patient to queue' })
  joinQueue(@Body() dto: JoinQueueDto) {
    // Do not pass the staff's user ID as the patient's user ID.
    // The staff member is creating a ticket for a walk-in patient.
    // If the patient is registered, staff passes dto.patientId.
    return this.queueService.joinQueue(dto, undefined);
  }

  @Post('join/online')
  // Any signed-in account: every account is also a patient (its own health
  // space), and the ticket is always taken for the caller (see joinOnline).
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Remote join queue from app (for yourself or a family member)' })
  @ActingPatientAware('BOOK')
  joinOnline(
    @Req() req: Request,
    @Body() dto: OnlineJoinQueueDto,
    @ActingPatientId() actingPatientId?: string,
  ) {
    return this.queueService.joinOnline(dto, req['user'].sub, actingPatientId);
  }

  // check-in endpoint removed — online tickets now join as WAITING directly.

  @Scope({ kind: 'queue_session', key: 'sessionId' })
  @Post('call-next/:sessionId')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Call next patient in queue' })
  callNext(@Req() req: Request, @Param('sessionId') sessionId: string) {
    return this.queueService.callNext(sessionId, req['user'].sub);
  }

  @Scope({ kind: 'queue_ticket' })
  @Patch('ticket/:id/start')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Start service for called patient' })
  startService(@Req() req: Request, @Param('id') id: string) {
    return this.queueService.startService(id, req['user']?.sub);
  }

  // ==================== Shared (branch) queue ====================

  /** How a branch schedules: PER_DOCTOR (pick a doctor) or SHARED (one queue + one book). */
  @Get('branch/:branchId/mode')
  @Public()
  async getBranchMode(@Param('branchId') branchId: string) {
    const b = await this.branchRepo.findOne({
      where: { id: branchId },
      select: ['id', 'schedulingMode', 'branchQueueSettings'] as any,
    });
    return {
      branchId,
      schedulingMode: b?.schedulingMode ?? 'PER_DOCTOR',
      onlineJoinEnabled: b?.branchQueueSettings?.onlineJoinEnabled !== false,
      maxQueueSize: b?.branchQueueSettings?.maxQueueSize ?? null,
    };
  }

  @Get('branch/:branchId/doctors-today')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: "Each doctor's day at the branch: works today, queue, appointments" })
  async getBranchDoctorsToday(@Req() req: Request, @Param('branchId') branchId: string) {
    await this.assertBranchStaff(req, branchId);
    return this.queueService.branchDoctorsToday(branchId);
  }

  @Get('branch/:branchId/shared')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Shared queue of a branch for today (with tickets)' })
  async getBranchShared(@Req() req: Request, @Param('branchId') branchId: string) {
    await this.assertBranchStaff(req, branchId);
    return this.queueService.getBranchQueueToday(branchId, req['user']?.sub);
  }

  @Get('branch/:branchId/upcoming')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Tickets already taken for later days (next opening days)' })
  async upcoming(@Req() req: Request, @Param('branchId') branchId: string, @Query('doctorId') doctorId?: string) {
    await this.assertBranchStaff(req, branchId);
    return this.queueService.upcomingSessions(branchId, doctorId && /^[0-9a-f-]{36}$/i.test(doctorId) ? doctorId : null);
  }

  @Post('branch/:branchId/call-next')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Shared queue: take the next patient (doctor = caller or body.doctorId)' })
  async callNextShared(@Req() req: Request, @Param('branchId') branchId: string, @Body() body: { doctorId?: string; anyDoctor?: boolean }) {
    await this.assertBranchStaff(req, branchId);
    return this.queueService.callNextShared(branchId, req['user'].sub, body?.doctorId || null, !!body?.anyDoctor);
  }

  @Patch('ticket/:id/assign')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Shared queue: assign a waiting ticket to a doctor (null releases it)' })
  async assignTicket(@Req() req: Request, @Param('id') id: string, @Body() body: { doctorId?: string | null }) {
    await this.assertTicketStaff(req, id);
    return this.queueService.assignTicket(id, body?.doctorId || null);
  }

  @Post('ticket/:id/patient')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Link the ticket to its patient record (found or created)' })
  async ensureTicketPatient(@Req() req: Request, @Param('id') id: string) {
    await this.assertTicketStaff(req, id);
    return this.queueService.ensureTicketPatient(id);
  }

  @Patch('ticket/:id/complete')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Complete service' })
  completeService(@Param('id') id: string) {
    return this.queueService.completeService(id);
  }

  @Scope({ kind: 'queue_ticket' })
  @Patch('ticket/:id/no-show')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Mark patient as no-show' })
  markNoShow(@Param('id') id: string) {
    return this.queueService.markNoShow(id);
  }

  @Scope({ kind: 'queue_ticket' })
  @Patch('ticket/:id/skip')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Skip patient' })
  skipTicket(@Param('id') id: string) {
    return this.queueService.skipTicket(id);
  }

  @Scope({ kind: 'queue_ticket' })
  @Patch('ticket/:id/hold')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Put ticket on hold' })
  holdTicket(@Param('id') id: string, @Body() dto: HoldTicketDto) {
    return this.queueService.putOnHold(id, dto);
  }

  @Scope({ kind: 'queue_ticket' })
  @Patch('ticket/:id/resume-hold')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Resume ticket from hold' })
  resumeHold(@Param('id') id: string) {
    return this.queueService.resumeFromHold(id);
  }

  @Scope({ kind: 'queue_ticket' }, { kind: 'queue_session', in: 'body', key: 'targetQueueSessionId', optional: true })
  @Patch('ticket/:id/transfer')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST)
  @ApiOperation({ summary: 'Transfer ticket to another doctor' })
  transferTicket(@Param('id') id: string, @Body() dto: TransferTicketDto) {
    return this.queueService.transferTicket(id, dto);
  }

  @Scope({ kind: 'queue_ticket' })
  @Patch('ticket/:id/cancel')
  // @Scope above: the ticket's own account, or staff of its facility
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Cancel ticket' })
  cancelTicket(@Param('id') id: string) {
    return this.queueService.cancelTicket(id);
  }

  @Scope({ kind: 'queue_ticket' })
  @Get('ticket/:id')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get ticket detail' })
  getTicket(@Param('id') id: string) {
    return this.queueService.getTicket(id);
  }

  @Get('my-ticket')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Patient's active ticket(s)" })
  @ActingPatientAware('VIEW')
  getMyTickets(@Req() req: Request, @ActingPatientId() actingPatientId?: string) {
    if (actingPatientId) return this.queueService.getMyTickets(actingPatientId, true);
    return this.queueService.getMyTickets(req['user'].sub);
  }

  @Get('history')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Patient's past/completed tickets" })
  @ActingPatientAware('VIEW')
  getTicketHistory(@Req() req: Request, @ActingPatientId() actingPatientId?: string) {
    if (actingPatientId) return this.queueService.getTicketHistory(actingPatientId, true);
    return this.queueService.getTicketHistory(req['user'].sub);
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('ticket/:ticketId/public')
  @Public()
  @ApiOperation({ summary: 'Public ticket tracking page (real-time position)' })
  getPublicTicketStatus(@Param('ticketId') ticketId: string) {
    return this.queueService.getPublicTicketStatus(ticketId);
  }

  // ==================== Display Endpoints (Public) ====================

  @Get('branch/:branchId/display')
  @Public()
  @ApiOperation({
    summary: 'Branch TV display — all active sessions with full context',
  })
  getBranchDisplay(@Param('branchId') branchId: string) {
    return this.queueService.getDisplayData(branchId);
  }

  @Get('display/:branchId')
  @Public()
  @ApiOperation({ summary: 'TV/display screen data — current + next N' })
  getDisplay(@Param('branchId') branchId: string) {
    return this.queueService.getDisplayData(branchId);
  }

  @Get('display/:branchId/:doctorId')
  @Public()
  @ApiOperation({ summary: 'Display for specific doctor' })
  getDisplayForDoctor(
    @Param('branchId') branchId: string,
    @Param('doctorId') doctorId: string,
  ) {
    return this.queueService.getDisplayData(branchId, doctorId);
  }

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @AuthorizedInHandler('position and wait estimate only, no personal data')
  @Get('position/:ticketId')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Real-time position & ETA' })
  getPosition(@Param('ticketId') ticketId: string) {
    return this.queueService.getPosition(ticketId);
  }

  // ==================== Priority Category Endpoints ====================

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId', level: 'manage' })
  @Post('priority-category')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Create priority category' })
  createPriorityCategory(@Body() dto: CreatePriorityCategoryDto) {
    return this.priorityService.create(dto);
  }

  @Scope({ kind: 'clinic' })
  @Get('priority-categories/:clinicId')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List priority categories for clinic' })
  getPriorityCategories(@Param('clinicId') clinicId: string) {
    return this.priorityService.findAll(clinicId);
  }

  @Scope({ kind: 'priority_category', level: 'manage' })
  @Patch('priority-category/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Update priority category' })
  updatePriorityCategory(
    @Param('id') id: string,
    @Body() dto: UpdatePriorityCategoryDto,
  ) {
    return this.priorityService.update(id, dto);
  }

  @Scope({ kind: 'priority_category', level: 'manage' })
  @Delete('priority-category/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Delete priority category' })
  deletePriorityCategory(@Param('id') id: string) {
    return this.priorityService.remove(id);
  }

  // ==================== Branch Settings ====================

  @Scope({ kind: 'clinic', key: 'branchId', level: 'manage' })
  @Patch('branch-settings/:branchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Update branch queue settings' })
  async updateBranchSettings(
    @Param('branchId') branchId: string,
    @Body() dto: UpdateBranchQueueSettingsDto,
  ) {
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    if (!branch) throw new Error('Branch not found');

    const currentSettings = branch.branchQueueSettings || {};
    const merged = { ...currentSettings, ...dto };
    await this.branchRepo.update(branchId, {
      branchQueueSettings: merged,
    });
    return this.branchRepo.findOne({ where: { id: branchId } });
  }

  // ==================== Stats & Analytics Endpoints ====================

  @Scope({ kind: 'queue_session', key: 'sessionId' })
  @Get('stats/session/:sessionId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Session stats' })
  getSessionStats(@Param('sessionId') sessionId: string) {
    return this.analyticsService.getDailyReport(sessionId);
  }

  @Scope({ kind: 'doctor', key: 'doctorId', level: 'access' })
  @Get('stats/doctor/:doctorId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Doctor performance stats' })
  getDoctorStats(
    @Param('doctorId') doctorId: string,
    @Query() query: QueueStatsQueryDto,
  ) {
    return this.analyticsService.getDoctorPerformance(
      doctorId,
      query.dateFrom,
      query.dateTo,
    );
  }

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('stats/branch/:branchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Branch report' })
  getBranchStats(
    @Param('branchId') branchId: string,
    @Query() query: QueueStatsQueryDto,
  ) {
    return this.analyticsService.getBranchReport(branchId, query);
  }

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('stats/peak-hours/:branchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Peak hours analysis' })
  getPeakHours(
    @Param('branchId') branchId: string,
    @Query() query: QueueStatsQueryDto,
  ) {
    return this.analyticsService.getPeakHoursAnalysis(
      branchId,
      query.dateFrom,
      query.dateTo,
    );
  }

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('stats/trends/:branchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Wait time trends' })
  getTrends(
    @Param('branchId') branchId: string,
    @Query() query: QueueStatsQueryDto,
  ) {
    return this.analyticsService.getWaitTimeTrends(branchId, query);
  }

  // ==================== Schedule Endpoints ====================

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('schedule/:branchId/:doctorId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, role_type.DOCTOR)
  @ApiOperation({ summary: 'Get auto-schedule for doctor+branch' })
  getSchedule(
    @Param('branchId') branchId: string,
    @Param('doctorId') doctorId: string,
  ) {
    return this.queueService.getSchedule(doctorId, branchId);
  }

  @Scope({ kind: 'clinic', key: 'branchId' })
  @Put('schedule/:branchId/:doctorId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, role_type.DOCTOR)
  @ApiOperation({ summary: 'Upsert auto-schedule for doctor+branch' })
  upsertSchedule(
    @Param('branchId') branchId: string,
    @Param('doctorId') doctorId: string,
    @Body() dto: UpsertDoctorQueueScheduleDto,
  ) {
    return this.queueService.upsertSchedule(doctorId, branchId, dto);
  }
}
