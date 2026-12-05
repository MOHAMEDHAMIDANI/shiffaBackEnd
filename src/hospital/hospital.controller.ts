import { RequireFacilityType } from 'src/common/guards/facility-type.guard';
import { FacilityType } from 'src/common/enum/all.enum';
import { Controller, Get, Post, Put, Param, Body, Query, UseGuards } from '@nestjs/common';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { HospitalService } from './hospital.service';
import { AssignBedDto, AssignBedNewPatientDto } from './dto/bed.dto';
import { GetUserId } from 'src/common/decorators/user.decorator';

import { ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';

@Controller('hospital')
@UseGuards(RolesGuard)
@Roles(...ALL_CLINIC_ROLES)
@RequireFacilityType(FacilityType.HOSPITAL)
@RequireFeature('inpatient')
export class HospitalController {
  constructor(private readonly hospitalService: HospitalService) {}

  // ─── Departments ─────────────────────────────────────────

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId', level: 'manage' }, { kind: 'clinic', in: 'body', key: 'branchId', optional: true, level: 'manage' })
  @Post('department')
  async createDepartment(@Body() body: any) {
    return this.hospitalService.createDepartment(body);
  }

  @Scope({ kind: 'clinic' })
  @Get('department/clinic/:clinicId')
  async getDepartments(@Param('clinicId') clinicId: string) {
    return this.hospitalService.getDepartments(clinicId);
  }

  @Scope({ kind: 'department' })
  @Get('department/:id')
  async getDepartmentById(@Param('id') id: string) {
    return this.hospitalService.getDepartmentById(id);
  }

  @Scope({ kind: 'department', level: 'manage' })
  @Put('department/:id')
  async updateDepartment(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateDepartment(id, body);
  }

  @Scope({ kind: 'department', level: 'manage' })
  @Post('department/delete/:id') // Using POST for delete for easier handling in some frontends or just @Delete
  async deleteDepartment(@Param('id') id: string) {
    return this.hospitalService.deleteDepartment(id);
  }

  @Scope({ kind: 'department', level: 'manage' })
  @Post('department/restore/:id')
  async restoreDepartment(@Param('id') id: string) {
    return this.hospitalService.restoreDepartment(id);
  }

  // ─── Wards ───────────────────────────────────────────────

  @Scope({ kind: 'department', in: 'body', key: 'departmentId', level: 'manage' })
  @Post('ward')
  async createWard(@Body() body: any) {
    return this.hospitalService.createWard(body);
  }

  @Scope({ kind: 'department', key: 'departmentId' })
  @Get('ward/department/:departmentId')
  async getWards(@Param('departmentId') departmentId: string) {
    return this.hospitalService.getWards(departmentId);
  }

  @Scope({ kind: 'ward', level: 'manage' })
  @Put('ward/:id')
  async updateWard(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateWard(id, body);
  }

  @Scope({ kind: 'ward', level: 'manage' })
  @Post('ward/delete/:id')
  async deleteWard(@Param('id') id: string) {
    return this.hospitalService.deleteWard(id);
  }

  @Scope({ kind: 'ward', level: 'manage' })
  @Post('ward/restore/:id')
  async restoreWard(@Param('id') id: string) {
    return this.hospitalService.restoreWard(id);
  }

  // ─── Rooms ───────────────────────────────────────────────

  @Scope({ kind: 'ward', in: 'body', key: 'wardId', level: 'manage' })
  @Post('room')
  async createRoom(@Body() body: any) {
    return this.hospitalService.createRoom(body);
  }

  @Scope({ kind: 'ward', key: 'wardId' })
  @Get('room/ward/:wardId')
  async getRooms(@Param('wardId') wardId: string) {
    return this.hospitalService.getRooms(wardId);
  }

  @Scope({ kind: 'room', level: 'manage' })
  @Put('room/:id')
  async updateRoom(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateRoom(id, body);
  }

  @Scope({ kind: 'room', level: 'manage' })
  @Post('room/delete/:id')
  async deleteRoom(@Param('id') id: string) {
    return this.hospitalService.deleteRoom(id);
  }

  @Scope({ kind: 'room', level: 'manage' })
  @Post('room/restore/:id')
  async restoreRoom(@Param('id') id: string) {
    return this.hospitalService.restoreRoom(id);
  }

  // ─── Beds ────────────────────────────────────────────────

  @Scope({ kind: 'room', in: 'body', key: 'roomId', level: 'manage' })
  @Post('bed')
  async createBed(@Body() body: any) {
    return this.hospitalService.createBed(body);
  }

  @Scope({ kind: 'room', key: 'roomId' })
  @Get('bed/room/:roomId')
  async getBeds(@Param('roomId') roomId: string) {
    return this.hospitalService.getBeds(roomId);
  }

  @Scope({ kind: 'bed' })
  @Put('bed/:id')
  async updateBed(@Param('id') id: string, @Body() body: any) {
    return this.hospitalService.updateBed(id, body);
  }

  @Scope({ kind: 'bed', level: 'manage' })
  @Post('bed/delete/:id')
  async deleteBed(@Param('id') id: string) {
    return this.hospitalService.deleteBed(id);
  }

  @Scope({ kind: 'bed', level: 'manage' })
  @Post('bed/restore/:id')
  async restoreBed(@Param('id') id: string) {
    return this.hospitalService.restoreBed(id);
  }

  @Scope({ kind: 'clinic' })
  @Get('bed/available/:clinicId')
  async getAvailableBeds(@Param('clinicId') clinicId: string) {
    return this.hospitalService.getAvailableBeds(clinicId);
  }

  // ─── Bed Assignments ─────────────────────────────────────

  @Scope({ kind: 'bed', in: 'body', key: 'bedId' })
  @Post('bed/assign')
  async assignBed(@Body() body: AssignBedDto, @GetUserId() userId: string) {
    return this.hospitalService.assignBed({ ...body, assignedById: userId });
  }

  @Scope({ kind: 'bed', in: 'body', key: 'bedId' }, { kind: 'clinic', in: 'body', key: 'clinicId' })
  @Post('bed/assign-with-new-patient')
  async assignBedWithNewPatient(@Body() body: AssignBedNewPatientDto, @GetUserId() userId: string) {
    return this.hospitalService.assignBedWithNewPatient({ ...body, assignedById: userId });
  }

  @Scope({ kind: 'bed_assignment', key: 'assignmentId' })
  @Put('bed/discharge/:assignmentId')
  async dischargeBed(@Param('assignmentId') assignmentId: string, @GetUserId() userId: string) {
    return this.hospitalService.dischargeBed(assignmentId, userId);
  }

  @Scope({ kind: 'clinic' })
  @Get('bed/assignments/:clinicId')
  async getActiveAssignments(@Param('clinicId') clinicId: string) {
    return this.hospitalService.getActiveAssignments(clinicId);
  }

  @Scope({ kind: 'bed', key: 'bedId' })
  @Get('bed/history/:bedId')
  async getBedHistory(@Param('bedId') bedId: string) {
    return this.hospitalService.getBedHistory(bedId);
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  // A patient's past stays are readable in any facility (clinics keep their old history)
  @RequireFacilityType()
  @RequireFeature('')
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

  // ─── Unit census ─────────────────────────────────────────

  @Scope({ kind: 'clinic' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('census/:clinicId')
  getCensus(@Param('clinicId') clinicId: string, @Query('branchId') branchId?: string) {
    return this.hospitalService.getCensus(clinicId, branchId);
  }

  // ─── Full Hierarchy ──────────────────────────────────────

  @Scope({ kind: 'clinic' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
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
