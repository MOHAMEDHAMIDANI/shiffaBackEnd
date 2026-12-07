import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { ServiceRequestService } from './service_request.service';
import { role_type, service_request_status } from 'src/common/enum/all.enum';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('service-request')
@UseGuards(AuthGuard)
export class ServiceRequestController {
  constructor(private readonly srService: ServiceRequestService) {}

  // ─── Service Requests ────────────────────────────────────

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId' }, { kind: 'clinic', in: 'body', key: 'branchId', optional: true }, { kind: 'patient', in: 'body', key: 'patientId', patient: 'contribute' })
  @Post()
  async createRequest(@Body() body: any) {
    return this.srService.createRequest(body);
  }

  @Scope({ kind: 'service_request' })
  @Get(':id')
  async getRequest(@Param('id') id: string) {
    return this.srService.findRequestById(id);
  }

  @Scope({ kind: 'clinic' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('clinic/:clinicId')
  async getByClinic(
    @Param('clinicId') clinicId: string,
    @Query('status') status?: service_request_status,
    @Query('branchId') branchId?: string,
  ) {
    return this.srService.getRequestsByClinic(clinicId, status, branchId);
  }

  @AuthorizedInHandler('own task list only (or platform admin)')
  @Get('assignee/:assigneeId')
  async getByAssignee(
    @Param('assigneeId') assigneeId: string,
    @Req() req: any,
    @Query('status') status?: service_request_status,
  ) {
    // Only your own task list (platform admins may look at anyone's)
    const u = req.user;
    if (assigneeId !== u?.sub && u?.role !== role_type.ADMIN && u?.role !== role_type.SUPER_ADMIN) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    return this.srService.getRequestsByAssignee(assigneeId, status);
  }

  @Scope({ kind: 'patient', key: 'patientId' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('patient/:patientId')
  async getByPatient(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.srService.getRequestsByPatient(patientId, branchId);
  }

  @Scope({ kind: 'bed_assignment' })
  @Get('bed-assignment/:id')
  async getByBedAssignment(@Param('id') id: string) {
    return this.srService.getRequestsByBedAssignment(id);
  }

  @Scope({ kind: 'service_request' })
  @Put(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() body: { status: service_request_status; completedById?: string },
  ) {
    return this.srService.updateRequestStatus(
      id,
      body.status,
      body.completedById,
    );
  }

  @Scope({ kind: 'service_request' })
  @Put(':id/escalate')
  async escalate(
    @Param('id') id: string,
    @Body() body: { escalatedToId: string },
  ) {
    return this.srService.escalateRequest(id, body.escalatedToId);
  }

  /** @deprecated Use PATCH :id/complete/:occurrenceId instead */
  @Scope({ kind: 'service_request' })
  @Put(':id/checklist/:index')
  async completeChecklistItem(
    @Param('id') id: string,
    @Param('index') index: string,
    @Body() body: { completedById: string },
  ) {
    return this.srService.completeChecklistItem(
      id,
      parseInt(index),
      body.completedById,
    );
  }

  @Scope({ kind: 'service_request' })
  @Patch(':id/complete/:occurrenceId')
  async completeOccurrence(
    @Param('id') id: string,
    @Param('occurrenceId') occurrenceId: string,
    @Body() body: { completedById: string },
  ) {
    return this.srService.completeOccurrence(
      id,
      occurrenceId,
      body.completedById,
    );
  }

  @Scope({ kind: 'service_request' })
  @Patch(':id/skip/:occurrenceId')
  async skipOccurrence(
    @Param('id') id: string,
    @Param('occurrenceId') occurrenceId: string,
    @Body() body: { skippedById: string; reason?: string },
  ) {
    return this.srService.skipOccurrence(
      id,
      occurrenceId,
      body.skippedById,
      body.reason,
    );
  }

  @Scope({ kind: 'service_request' })
  @Post(':id/cancel')
  async cancelTask(@Param('id') id: string) {
    return this.srService.cancelTask(id);
  }

  // ─── Medication Schedules ────────────────────────────────

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId' }, { kind: 'patient', in: 'body', key: 'patientId', patient: 'contribute' })
  @Post('schedule')
  async createSchedule(@Body() body: any) {
    return this.srService.createSchedule(body);
  }

  @Scope({ kind: 'patient', key: 'patientId' })
  @Get('schedule/patient/:patientId')
  async getSchedulesForPatient(
    @Param('patientId') patientId: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.srService.getSchedulesForPatient(
      patientId,
      activeOnly !== 'false',
    );
  }

  @Scope({ kind: 'clinic' })
  @Get('schedule/clinic/:clinicId')
  async getSchedulesForClinic(@Param('clinicId') clinicId: string) {
    return this.srService.getSchedulesForClinic(clinicId);
  }

  @Scope({ kind: 'medication_schedule' })
  @Put('schedule/:id/deactivate')
  async deactivateSchedule(@Param('id') id: string) {
    return this.srService.deactivateSchedule(id);
  }

  // ─── Dose History ────────────────────────────────────────

  @Scope({ kind: 'patient', in: 'body', key: 'patientId', patient: 'contribute' }, { kind: 'medication_schedule', in: 'body', key: 'scheduleId', optional: true })
  @Post('dose')
  async recordDose(@Body() body: any) {
    return this.srService.recordDose(body);
  }

  @Scope({ kind: 'patient', key: 'patientId' })
  @Get('dose/patient/:patientId')
  async getDoseHistory(
    @Param('patientId') patientId: string,
    @Query('scheduleId') scheduleId?: string,
  ) {
    return this.srService.getDoseHistory(patientId, scheduleId);
  }
}
