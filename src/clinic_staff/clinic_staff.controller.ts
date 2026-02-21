import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  Request,
  Req,
  Query,
} from '@nestjs/common';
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
import { role_type, staff_permission, ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';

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
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, role_type.SUPER_ADMIN)
  @Permissions(staff_permission.MANAGE_STAFF)
  async createStaff(@Body() createClinicStaffDto: CreateClinicStaffDto, @Req() req: Request) {
    const adminId = (req as any).user.sub;
    return this.staffService.createStaff(createClinicStaffDto, adminId);
  }

  @Public()
  @Post('claim-invitation')
  @ApiOperation({ summary: 'Claim a staff invitation' })
  async claimInvitation(@Body() dto: ClaimInvitationDto) {
    return this.staffService.claimInvitation(dto);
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
    @Query('branchId') branchId?: string,
  ) {
    return this.staffService.checkStaffCoverage(
      clinicId,
      date,
      startTime,
      endTime,
      branchId,
    );
  }

  // ==================== Custom Roles Endpoints ====================

  @Post('roles')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Create a new custom role template for a clinic' })
  async createRole(@Body() dto: CreateClinicRoleDto) {
    return this.staffService.createRole(dto.clinicId, dto);
  }

  @Get('roles/clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all custom roles for a clinic' })
  async getRolesByClinic(@Param('clinicId') clinicId: string) {
    return this.staffService.getRolesByClinic(clinicId);
  }

  @Put('roles/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Update a custom role' })
  async updateRole(@Param('id') id: string, @Body() dto: UpdateClinicRoleDto) {
    return this.staffService.updateRole(id, dto);
  }

  @Delete('roles/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Delete a custom role' })
  async deleteRole(@Param('id') id: string) {
    await this.staffService.deleteRole(id);
    return { success: true, message: 'Role deleted successfully' };
  }

  // ==================== Staff Endpoints ====================


  // ==================== Schedule Endpoints ====================

  @Post('schedule')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_SCHEDULES)
  @ApiOperation({ summary: 'Create a schedule entry for a staff member' })
  async createSchedule(@Body() dto: CreateStaffScheduleDto) {
    return this.staffService.createSchedule(dto);
  }

  @Get('schedule/:staffId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  // No explicit granular permission here because users can view their own schedule.
  // The service layer might enforce further checks if a user tries to view someone else's.
  @ApiOperation({ summary: 'Get schedule for a specific staff member' })
  async getStaffSchedule(@Param('staffId') staffId: string) {
    return this.staffService.getStaffSchedule(staffId);
  }

  @Put('schedule/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_SCHEDULES)
  @ApiOperation({ summary: 'Update a staff schedule entry' })
  async updateSchedule(
    @Param('id') id: string,
    @Body() dto: UpdateStaffScheduleDto,
  ) {
    return this.staffService.updateSchedule(id, dto);
  }

  @Delete('schedule/:id')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_SCHEDULES)
  @ApiOperation({ summary: 'Delete a staff schedule entry' })
  async deleteSchedule(@Param('id') id: string) {
    await this.staffService.deleteSchedule(id);
    return { success: true, message: 'Schedule deleted successfully' };
  }

  // ==================== Leave Endpoints ====================

  @Post('leave')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  // No strict granular permission required to apply for one's own leave.
  @ApiOperation({ summary: 'Apply for leave' })
  async applyForLeave(@Body() dto: CreateStaffLeaveDto) {
    return this.staffService.applyForLeave(dto);
  }

  @Get('leave/:staffId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @ApiOperation({ summary: 'Get leave requests for a staff member' })
  async getStaffLeaves(@Param('staffId') staffId: string) {
    return this.staffService.getStaffLeaves(staffId);
  }

  @Get('leave/pending/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all pending leave requests for a clinic' })
  async getPendingLeaves(@Param('clinicId') clinicId: string) {
    return this.staffService.getPendingLeaves(clinicId);
  }

  @Put('leave/:id/approve')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Approve a leave request' })
  async approveLeave(
    @Param('id') id: string,
    @Req() req: Request,
  ) {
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

  @Get('clinic/:clinicId')
  @Roles(role_type.SUPER_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  @ApiOperation({ summary: 'Get all staff members for a clinic' })
  async getStaffByClinic(@Param('clinicId') clinicId: string) {
    return this.staffService.findAllByClinic(clinicId);
  }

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
