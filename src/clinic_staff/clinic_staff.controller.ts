import {
  Controller,
  Post,
  Get,
  Put,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  Request,
  Req,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Scope } from 'src/common/scope/scope.decorator';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ClinicStaffService } from './clinic_staff.service';
import { CreateClinicStaffDto } from './dto/create-clinic-staff.dto';
import { UpdateClinicStaffDto } from './dto/update-clinic-staff.dto';
import { CreateStaffScheduleDto } from './dto/create-staff-schedule.dto';
import { UpdateStaffScheduleDto } from './dto/update-staff-schedule.dto';
import { CreateStaffLeaveDto } from './dto/create-staff-leave.dto';
import { UpdateStaffLeaveStatusDto } from './dto/update-staff-leave-status.dto';
import { CreateClinicRoleDto } from './dto/create-clinic-role.dto';
import { UpdateClinicRoleDto } from './dto/update-clinic-role.dto';
import { ClaimInvitationDto } from './dto/claim-invitation.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Permissions } from 'src/common/decorators/permissions.decorator';
import {
  role_type,
  staff_permission,
  ALL_CLINIC_ROLES,
} from 'src/common/enum/all.enum';

@ApiTags('Clinic Staff')
@ApiBearerAuth()
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Controller('clinic-staff')
export class ClinicStaffController {
  constructor(private readonly staffService: ClinicStaffService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new clinic staff member' })
  @ApiBearerAuth()
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    role_type.RADIOLOGY_OWNER,
    role_type.PHARMACY_OWNER,
    role_type.LAB_OWNER,
  )
  @Permissions(staff_permission.MANAGE_STAFF)
  async createStaff(
    @Body() createClinicStaffDto: CreateClinicStaffDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.sub;
    return this.staffService.createStaff(createClinicStaffDto, adminId);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('claim-invitation')
  @ApiOperation({ summary: 'Claim a staff invitation' })
  async claimInvitation(@Body() dto: ClaimInvitationDto) {
    return this.staffService.claimInvitation(dto);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('invitation/:token')
  @ApiOperation({ summary: 'Get details of a staff invitation' })
  async getInvitationDetails(@Param('token') token: string) {
    return this.staffService.getInvitationDetails(token);
  }

  @Get('coverage/check')
  @ApiOperation({ summary: 'Check staff coverage for a specific time' })
  @ApiBearerAuth()
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  async checkCoverage(
    @Query('clinicId') clinicId: string,
    @Query('date') date: string,
    @Query('startTime') startTime: string,
    @Query('endTime') endTime: string,
    @Query('branchId') branchId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.checkStaffCoverage(
      clinicId,
      date,
      startTime,
      endTime,
      branchId,
      userId,
    );
  }

  // ==================== Audit Logs Endpoints ====================

  @Get('audit/clinic/:clinicId')
  @Roles(
    role_type.SUPER_ADMIN,
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    ...ALL_CLINIC_ROLES,
  )
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get audit logs for a clinic' })
  async getClinicAuditLogs(
    @Param('clinicId') clinicId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.getAuditLogsByClinic(clinicId, userId);
  }

  @Scope({ kind: 'staff', key: 'staffId' })
  @Get('audit/staff/:staffId')
  @Roles(
    role_type.SUPER_ADMIN,
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    ...ALL_CLINIC_ROLES,
  )
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get audit logs for a specific staff member' })
  async getStaffAuditLogs(@Param('staffId') staffId: string) {
    return this.staffService.getAuditLogsByStaff(staffId);
  }

  // ==================== Custom Roles Endpoints ====================

  @Post('roles')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Create a new custom role template for a clinic' })
  async createRole(@Body() dto: CreateClinicRoleDto, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    return this.staffService.createRole(dto.clinicId, dto, adminId);
  }

  @Scope({ kind: 'clinic' })
  @Get('roles/clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all custom roles for a clinic' })
  async getRolesByClinic(
    @Param('clinicId') clinicId: string,
    @Req() req: Request,
  ) {
    return this.staffService.getRolesByClinic(clinicId);
  }

  @Scope({ kind: 'clinic' }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('staff-roles/:clinicId')
  @Roles(role_type.SUPER_ADMIN, role_type.DOCTOR, ...ALL_CLINIC_ROLES)
  // No strict permission required - read-only endpoint for task routing UI
  @ApiOperation({
    summary: 'Get all system and custom roles with active staff counts',
  })
  async getStaffRolesWithCounts(
    @Param('clinicId') clinicId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.staffService.getStaffRolesWithCounts(clinicId, branchId);
  }

  @Put('roles/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Update a custom role' })
  async updateRole(
    @Param('id') id: string,
    @Body() dto: UpdateClinicRoleDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.sub;
    return this.staffService.updateRole(id, dto, adminId);
  }

  @Delete('roles/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Delete a custom role' })
  async deleteRole(@Param('id') id: string, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    await this.staffService.deleteRole(id, adminId);
    return { success: true, message: 'Role deleted successfully' };
  }

  @Get('me/clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({
    summary: "Get the current user's staff record for a specific clinic",
  })
  async getMyStaffRecord(
    @Param('clinicId') clinicId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.findMyStaffRecord(userId, clinicId);
  }

  // ==================== Staff Endpoints ====================

  @Patch(':id/activate')
  @ApiOperation({ summary: 'Manually activate a staff member account' })
  @Roles(
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    role_type.SUPER_ADMIN,
    ...ALL_CLINIC_ROLES,
  )
  @Permissions(staff_permission.MANAGE_STAFF)
  async activateStaff(@Param('id') id: string, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    return this.staffService.activateStaff(id, adminId);
  }

  @Post(':id/resend-invitation')
  @ApiOperation({ summary: 'Resend invitation for a pending staff member' })
  @Roles(
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    role_type.SUPER_ADMIN,
    ...ALL_CLINIC_ROLES,
  )
  @Permissions(staff_permission.MANAGE_STAFF)
  async resendInvitation(@Param('id') id: string, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    return this.staffService.resendInvitation(id, adminId);
  }

  // ==================== Schedule Endpoints ====================

  @Post('schedule')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_SCHEDULES)
  @ApiOperation({ summary: 'Create a schedule entry for a staff member' })
  async createSchedule(
    @Body() dto: CreateStaffScheduleDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.sub;
    return this.staffService.createSchedule(dto, adminId);
  }

  @Get('schedules/clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({ summary: 'Get schedules for all staff members in a clinic' })
  async getClinicSchedules(
    @Param('clinicId') clinicId: string,
    @Req() req: Request,
    @Query('branchId') branchId?: string,
  ) {
    return this.staffService.getClinicSchedules(clinicId, branchId, (req as any).user.sub);
  }

  @Get('schedule/:staffId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  // No explicit granular permission here because users can view their own schedule.
  // The service layer might enforce further checks if a user tries to view someone else's.
  @ApiOperation({ summary: 'Get schedule for a specific staff member' })
  async getStaffSchedule(@Param('staffId') staffId: string, @Req() req: Request) {
    return this.staffService.getStaffSchedule(staffId, (req as any).user.sub);
  }


  @Put('schedule/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_SCHEDULES)
  @ApiOperation({ summary: 'Update a staff schedule entry' })
  async updateSchedule(
    @Param('id') id: string,
    @Body() dto: UpdateStaffScheduleDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.sub;
    return this.staffService.updateSchedule(id, dto, adminId);
  }

  @Delete('schedule/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_SCHEDULES)
  @ApiOperation({ summary: 'Delete a staff schedule entry' })
  async deleteSchedule(@Param('id') id: string, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    await this.staffService.deleteSchedule(id, adminId);
    return { success: true, message: 'Schedule deleted successfully' };
  }

  // ==================== Leave Endpoints ====================

  @Post('leave')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  // No strict granular permission required to apply for one's own leave.
  @ApiOperation({ summary: 'Apply for leave' })
  async applyForLeave(@Body() dto: CreateStaffLeaveDto, @Req() req: Request) {
    const userId = (req as any).user.sub;
    return this.staffService.applyForLeave(dto, userId);
  }

  // Leave Credits
  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId', level: 'manage' })
  @Post('leave/credits/renew-annual')
  @Roles(role_type.SUPER_ADMIN, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Run or test anniversary-based leave credits renewal for staff' })
  async renewAnnualStaffCredits(
    @Query('clinicId') clinicId?: string,
    @Query('asOfDate') asOfDate?: string,
  ) {
    return this.staffService.renewAllStaffAnnualCredits(
      asOfDate || new Date(),
      clinicId,
    );
  }

  @Get('leave/credits/:staffId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({ summary: 'Get leave credit balance for a staff member' })
  async getLeaveBalance(@Param('staffId') staffId: string, @Req() req: Request) {
    const userId = (req as any).user.sub;
    return this.staffService.getLeaveBalance(staffId, userId);
  }

  @Post('leave/credits/:staffId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Grant or deduct leave credits for a staff member' })
  async addLeaveCredits(
    @Param('staffId') staffId: string,
    @Body() body: { amount: number; reason?: string },
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.addLeaveCredits(
      staffId,
      body.amount,
      body.reason,
      userId,
    );
  }

  @Get('leave/credits/:staffId/history')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({ summary: 'Get leave credit history for a staff member' })
  async getLeaveCreditsHistory(@Param('staffId') staffId: string, @Req() req: Request) {
    const userId = (req as any).user.sub;
    return this.staffService.getLeaveCreditsHistory(staffId, userId);
  }

  @Get('leave/:staffId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({ summary: 'Get leave requests for a staff member' })
  async getStaffLeaves(@Param('staffId') staffId: string, @Req() req: Request) {
    const userId = (req as any).user.sub;
    return this.staffService.getStaffLeaves(staffId, userId);
  }

  @Get('leave/pending/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all pending leave requests for a clinic' })
  async getPendingLeaves(
    @Param('clinicId') clinicId: string,
    @Query('branchId') branchId: string | undefined,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.getPendingLeaves(clinicId, userId, branchId);
  }

  @Get('leaves/clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all leave requests for a clinic' })
  async getAllClinicLeaves(
    @Param('clinicId') clinicId: string,
    @Query('status') status: string | undefined,
    @Query('branchId') branchId: string | undefined,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.getAllClinicLeaves(clinicId, status, userId, branchId);
  }


  @Put('leave/:id/approve')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Approve a leave request' })
  async approveLeave(@Param('id') id: string, @Req() req: Request) {
    const userId = (req as any).user.sub;
    return this.staffService.approveLeave(id, userId);
  }

  @Put('leave/:id/reject')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Reject a leave request' })
  async rejectLeave(
    @Param('id') id: string,
    @Body() dto: UpdateStaffLeaveStatusDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.rejectLeave(id, userId, dto);
  }

  // ==================== Top-level Parameterized Routes (at bottom to avoid collisions) ====================

  @Get('clinic/:clinicId/chat-participants')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({
    summary: 'Minimal active staff list for chat (no MANAGE_STAFF required)',
  })
  async getChatParticipants(
    @Param('clinicId') clinicId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.findChatParticipants(clinicId, userId);
  }

  @Get('clinic/:clinicId/assignable-permissions')
  @Roles(
    role_type.SUPER_ADMIN,
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    ...ALL_CLINIC_ROLES,
  )
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({
    summary:
      'List staff permissions that can be assigned based on the clinic subscription plan',
  })
  async getAssignablePermissions(
    @Param('clinicId') clinicId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.getAssignablePermissions(clinicId, userId);
  }

  @Get('clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all staff members for a clinic' })
  async getStaffByClinic(
    @Param('clinicId') clinicId: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Query('branchId') branchId: string,
    @Req() req: Request,
  ) {
    const userId = (req as any).user.sub;
    return this.staffService.findAllByClinic(
      clinicId,
      userId,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 50,
      branchId || undefined,
    );
  }

  @Scope({ kind: 'staff' })
  @Get(':id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get details of a specific staff member' })
  async getStaff(@Param('id') id: string) {
    return this.staffService.findOne(id);
  }

  @Put(':id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Update a staff member' })
  async updateStaff(
    @Param('id') id: string,
    @Body() dto: UpdateClinicStaffDto,
    @Req() req: Request,
  ) {
    const adminId = (req as any).user.sub;
    return this.staffService.updateStaff(id, dto, adminId);
  }

  @Delete(':id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Deactivate a staff member' })
  async removeStaff(@Param('id') id: string, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    return this.staffService.removeStaff(id, adminId);
  }
}
