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
} from '@nestjs/common';
import { ServiceRequestService } from './service_request.service';
import { service_request_status } from 'src/common/enum/all.enum';

@Controller('service-request')
export class ServiceRequestController {
  constructor(private readonly srService: ServiceRequestService) {}

  // ─── Service Requests ────────────────────────────────────

  @Post()
  async createRequest(@Body() body: any) {
    return this.srService.createRequest(body);
  }

  @Get(':id')
  async getRequest(@Param('id') id: string) {
    return this.srService.findRequestById(id);
  }

  @Get('clinic/:clinicId')
  async getByClinic(
    @Param('clinicId') clinicId: string,
    @Query('status') status?: service_request_status,
    @Query('branchId') branchId?: string,
  ) {
    return this.srService.getRequestsByClinic(clinicId, status, branchId);
  }

  @Get('assignee/:assigneeId')
  async getByAssignee(
    @Param('assigneeId') assigneeId: string,
    @Query('status') status?: service_request_status,
  ) {
    return this.srService.getRequestsByAssignee(assigneeId, status);
  }

  @Get('patient/:patientId')
  async getByPatient(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.srService.getRequestsByPatient(patientId, branchId);
  }

  @Get('bed-assignment/:id')
  async getByBedAssignment(@Param('id') id: string) {
    return this.srService.getRequestsByBedAssignment(id);
  }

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

  @Put(':id/escalate')
  async escalate(
    @Param('id') id: string,
    @Body() body: { escalatedToId: string },
  ) {
    return this.srService.escalateRequest(id, body.escalatedToId);
  }

  /** @deprecated Use PATCH :id/complete/:occurrenceId instead */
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

  @Post(':id/cancel')
  async cancelTask(@Param('id') id: string) {
    return this.srService.cancelTask(id);
  }

  // ─── Medication Schedules ────────────────────────────────

  @Post('schedule')
  async createSchedule(@Body() body: any) {
    return this.srService.createSchedule(body);
  }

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

  @Get('schedule/clinic/:clinicId')
  async getSchedulesForClinic(@Param('clinicId') clinicId: string) {
    return this.srService.getSchedulesForClinic(clinicId);
  }

  @Put('schedule/:id/deactivate')
  async deactivateSchedule(@Param('id') id: string) {
    return this.srService.deactivateSchedule(id);
  }

  // ─── Dose History ────────────────────────────────────────

  @Post('dose')
  async recordDose(@Body() body: any) {
    return this.srService.recordDose(body);
  }

  @Get('dose/patient/:patientId')
  async getDoseHistory(
    @Param('patientId') patientId: string,
    @Query('scheduleId') scheduleId?: string,
  ) {
    return this.srService.getDoseHistory(patientId, scheduleId);
  }
}
