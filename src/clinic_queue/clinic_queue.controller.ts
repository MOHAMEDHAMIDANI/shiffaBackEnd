import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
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
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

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
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Open queue for doctor+branch+date' })
  openSession(@Req() req: Request, @Body() dto: CreateQueueSessionDto) {
    return this.queueService.openQueue(dto, req['user'].sub);
  }

  @Patch('session/:id/pause')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Pause queue session' })
  pauseSession(@Param('id') id: string) {
    return this.queueService.pauseQueue(id);
  }

  @Patch('session/:id/resume')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Resume queue session' })
  resumeSession(@Param('id') id: string) {
    return this.queueService.resumeQueue(id);
  }

  @Patch('session/:id/close')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.CLINIC_ADMIN)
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
  @Roles(role_type.RECEPTIONIST, role_type.NURSE, role_type.CLINIC_ADMIN, role_type.CLINIC_OWNER)
  @ApiOperation({ summary: 'Add walk-in patient to queue' })
  joinQueue(@Req() req: Request, @Body() dto: JoinQueueDto) {
    return this.queueService.joinQueue(dto, req['user'].sub);
  }

  @Post('join/online')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.PATIENT)
  @ApiOperation({ summary: 'Remote join queue from app' })
  joinOnline(@Req() req: Request, @Body() dto: OnlineJoinQueueDto) {
    return this.queueService.joinOnline(dto, req['user'].sub);
  }

  @Patch('ticket/:id/check-in')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.PATIENT, role_type.RECEPTIONIST, role_type.NURSE)
  @ApiOperation({ summary: 'Online patient arrives/checks in' })
  checkIn(@Param('id') id: string) {
    return this.queueService.checkInOnlinePatient(id);
  }

  @Post('call-next/:sessionId')
  @HttpCode(200)
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST, role_type.NURSE)
  @ApiOperation({ summary: 'Call next patient in queue' })
  callNext(@Req() req: Request, @Param('sessionId') sessionId: string) {
    return this.queueService.callNext(sessionId, req['user'].sub);
  }

  @Patch('ticket/:id/start')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR)
  @ApiOperation({ summary: 'Start service for called patient' })
  startService(@Param('id') id: string) {
    return this.queueService.startService(id);
  }

  @Patch('ticket/:id/complete')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR)
  @ApiOperation({ summary: 'Complete service' })
  completeService(@Param('id') id: string) {
    return this.queueService.completeService(id);
  }

  @Patch('ticket/:id/no-show')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST)
  @ApiOperation({ summary: 'Mark patient as no-show' })
  markNoShow(@Param('id') id: string) {
    return this.queueService.markNoShow(id);
  }

  @Patch('ticket/:id/skip')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.RECEPTIONIST)
  @ApiOperation({ summary: 'Skip patient' })
  skipTicket(@Param('id') id: string) {
    return this.queueService.skipTicket(id);
  }

  @Patch('ticket/:id/hold')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR)
  @ApiOperation({ summary: 'Put ticket on hold' })
  holdTicket(@Param('id') id: string, @Body() dto: HoldTicketDto) {
    return this.queueService.putOnHold(id, dto);
  }

  @Patch('ticket/:id/resume-hold')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR)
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
  @Roles(role_type.PATIENT, role_type.RECEPTIONIST)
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

  // ==================== Display Endpoints (Public) ====================

  @Get('display/:branchId')
  @ApiOperation({ summary: 'TV/display screen data — current + next N' })
  getDisplay(@Param('branchId') branchId: string) {
    return this.queueService.getDisplayData(branchId);
  }

  @Get('display/:branchId/:doctorId')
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
  @Roles(role_type.CLINIC_ADMIN)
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
  @Roles(role_type.CLINIC_ADMIN)
  @ApiOperation({ summary: 'Update priority category' })
  updatePriorityCategory(
    @Param('id') id: string,
    @Body() dto: UpdatePriorityCategoryDto,
  ) {
    return this.priorityService.update(id, dto);
  }

  @Delete('priority-category/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.CLINIC_ADMIN)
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
}
