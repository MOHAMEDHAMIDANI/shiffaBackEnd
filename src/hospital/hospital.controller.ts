import { Controller, Get, Post, Put, Param, Body, Query } from '@nestjs/common';
import { HospitalService } from './hospital.service';

import { Roles } from 'src/common/decorators/roles.decorator';
import {
  ALL_CLINIC_ROLES,
  SubscriptionPlanTier,
} from 'src/common/enum/all.enum';
import { RequirePlan } from 'src/common/decorators/require-plan.decorator';

@Controller('hospital')
@Roles(...ALL_CLINIC_ROLES)
@RequirePlan([
  SubscriptionPlanTier.CLINIC,
  SubscriptionPlanTier.PREMIUM,
  SubscriptionPlanTier.ENTERPRISE,
])
export class HospitalController {
  constructor(private readonly hospitalService: HospitalService) {}

  // ─── Departments ─────────────────────────────────────────

  @Post('department')
  async createDepartment(@Body() body: any) {
    return this.hospitalService.createDepartment(body);
  }

  @Get('department/clinic/:clinicId')
  async getDepartments(@Param('clinicId') clinicId: string) {
    return this.hospitalService.getDepartments(clinicId);
  }

  @Get('department/:id')
  async getDepartmentById(@Param('id') id: string) {
    return this.hospitalService.getDepartmentById(id);
  }

  @Put('department/:id')
  async updateDepartment(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateDepartment(id, body);
  }

  @Post('department/delete/:id') // Using POST for delete for easier handling in some frontends or just @Delete
  async deleteDepartment(@Param('id') id: string) {
    return this.hospitalService.deleteDepartment(id);
  }

  @Post('department/restore/:id')
  async restoreDepartment(@Param('id') id: string) {
    return this.hospitalService.restoreDepartment(id);
  }

  // ─── Wards ───────────────────────────────────────────────

  @Post('ward')
  async createWard(@Body() body: any) {
    return this.hospitalService.createWard(body);
  }

  @Get('ward/department/:departmentId')
  async getWards(@Param('departmentId') departmentId: string) {
    return this.hospitalService.getWards(departmentId);
  }

  @Put('ward/:id')
  async updateWard(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateWard(id, body);
  }

  @Post('ward/delete/:id')
  async deleteWard(@Param('id') id: string) {
    return this.hospitalService.deleteWard(id);
  }

  @Post('ward/restore/:id')
  async restoreWard(@Param('id') id: string) {
    return this.hospitalService.restoreWard(id);
  }

  // ─── Rooms ───────────────────────────────────────────────

  @Post('room')
  async createRoom(@Body() body: any) {
    return this.hospitalService.createRoom(body);
  }

  @Get('room/ward/:wardId')
  async getRooms(@Param('wardId') wardId: string) {
    return this.hospitalService.getRooms(wardId);
  }

  @Put('room/:id')
  async updateRoom(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateRoom(id, body);
  }

  @Post('room/delete/:id')
  async deleteRoom(@Param('id') id: string) {
    return this.hospitalService.deleteRoom(id);
  }

  @Post('room/restore/:id')
  async restoreRoom(@Param('id') id: string) {
    return this.hospitalService.restoreRoom(id);
  }

  // ─── Beds ────────────────────────────────────────────────

  @Post('bed')
  async createBed(@Body() body: any) {
    return this.hospitalService.createBed(body);
  }

  @Get('bed/room/:roomId')
  async getBeds(@Param('roomId') roomId: string) {
    return this.hospitalService.getBeds(roomId);
  }

  @Put('bed/:id')
  async updateBed(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateBed(id, body);
  }

  @Post('bed/delete/:id')
  async deleteBed(@Param('id') id: string) {
    return this.hospitalService.deleteBed(id);
  }

  @Post('bed/restore/:id')
  async restoreBed(@Param('id') id: string) {
    return this.hospitalService.restoreBed(id);
  }

  @Get('bed/available/:clinicId')
  async getAvailableBeds(@Param('clinicId') clinicId: string) {
    return this.hospitalService.getAvailableBeds(clinicId);
  }

  // ─── Bed Assignments ─────────────────────────────────────

  @Post('bed/assign')
  async assignBed(@Body() body: any) {
    return this.hospitalService.assignBed(body);
  }

  @Post('bed/assign-with-new-patient')
  async assignBedWithNewPatient(@Body() body: any) {
    return this.hospitalService.assignBedWithNewPatient(body);
  }

  @Put('bed/discharge/:assignmentId')
  async dischargeBed(@Param('assignmentId') assignmentId: string) {
    return this.hospitalService.dischargeBed(assignmentId);
  }

  @Get('bed/assignments/:clinicId')
  async getActiveAssignments(@Param('clinicId') clinicId: string) {
    return this.hospitalService.getActiveAssignments(clinicId);
  }

  @Get('bed/history/:bedId')
  async getBedHistory(@Param('bedId') bedId: string) {
    return this.hospitalService.getBedHistory(bedId);
  }

  @Get('bed/patient-history/:patientId')
  async getPatientBedHistory(
    @Param('patientId') patientId: string,
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.hospitalService.getPatientBedHistory(
      patientId,
      clinicId,
      branchId,
    );
  }

  // ─── Full Hierarchy ──────────────────────────────────────

  @Get('hierarchy/:clinicId')
  async getFullHierarchy(
    @Param('clinicId') clinicId: string,
    @Query('branchId') branchId?: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.hospitalService.getFullHierarchy(
      clinicId,
      branchId,
      includeArchived === 'true',
    );
  }
}
