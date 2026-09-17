import {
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

@ApiTags('Clinic Queue')
@Controller('clinic-queue')
export class ClinicQueueController {
  constructor(
    private readonly queueService: ClinicQueueService,
    private readonly priorityService: QueuePriorityService,
    private readonly analyticsService: QueueAnalyticsService,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
  ) {}

  // ==================== Session Endpoints ====================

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

  @Get('session/:id')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get session with tickets' })
  getSession(@Param('id') id: string) {
    return this.queueService.getSessionWithTickets(id);
  }

  @Get('sessions')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List sessions (filter by branch/doctor/date)' })
  listSessions(@Query() filters: QueueFilterDto) {
    return this.queueService.listSessions(filters);
  }

  // ==================== Ticket Endpoints ====================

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
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.PATIENT)
  @ApiOperation({ summary: 'Remote join queue from app' })
  joinOnline(@Req() req: Request, @Body() dto: OnlineJoinQueueDto) {
    return this.queueService.joinOnline(dto, req['user'].sub);
  }

  // check-in endpoint removed — online tickets now join as WAITING directly.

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
  startService(@Param('id') id: string) {
    return this.queueService.startService(id);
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

  @Patch('ticket/:id/transfer')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST)
  @ApiOperation({ summary: 'Transfer ticket to another doctor' })
  transferTicket(@Param('id') id: string, @Body() dto: TransferTicketDto) {
    return this.queueService.transferTicket(id, dto);
  }

  @Patch('ticket/:id/cancel')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(
    role_type.PATIENT,
    role_type.DOCTOR,
    role_type.RECEPTIONIST,
    role_type.NURSE,
    role_type.CLINIC_ADMIN,
    role_type.CLINIC_OWNER,
  )
  @ApiOperation({ summary: 'Cancel ticket' })
  cancelTicket(@Param('id') id: string) {
    return this.queueService.cancelTicket(id);
  }

  @Get('ticket/:id')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get ticket detail' })
  getTicket(@Param('id') id: string) {
    return this.queueService.getTicket(id);
  }

  @Get('my-ticket')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Patient's active ticket(s)" })
  getMyTickets(@Req() req: Request) {
    return this.queueService.getMyTickets(req['user'].sub);
  }

  @Get('history')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Patient's past/completed tickets" })
  getTicketHistory(@Req() req: Request) {
    return this.queueService.getTicketHistory(req['user'].sub);
  }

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

  @Get('position/:ticketId')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Real-time position & ETA' })
  getPosition(@Param('ticketId') ticketId: string) {
    return this.queueService.getPosition(ticketId);
  }

  // ==================== Priority Category Endpoints ====================

  @Post('priority-category')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Create priority category' })
  createPriorityCategory(@Body() dto: CreatePriorityCategoryDto) {
    return this.priorityService.create(dto);
  }

  @Get('priority-categories/:clinicId')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List priority categories for clinic' })
  getPriorityCategories(@Param('clinicId') clinicId: string) {
    return this.priorityService.findAll(clinicId);
  }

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

  @Delete('priority-category/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Delete priority category' })
  deletePriorityCategory(@Param('id') id: string) {
    return this.priorityService.remove(id);
  }

  // ==================== Branch Settings ====================

  @Patch('branch-settings/:branchId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN)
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

  @Get('stats/session/:sessionId')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Session stats' })
  getSessionStats(@Param('sessionId') sessionId: string) {
    return this.analyticsService.getDailyReport(sessionId);
  }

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
