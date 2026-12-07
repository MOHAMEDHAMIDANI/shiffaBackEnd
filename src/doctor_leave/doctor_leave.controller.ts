import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { DoctorLeaveService } from './doctor_leave.service';
import { CreateDoctorLeaveRequestDto } from './dto/create-doctor_leave.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { Permissions } from 'src/common/decorators/permissions.decorator';
import {
  role_type,
  leave_request_status,
  staff_permission,
  ALL_CLINIC_ROLES,
} from 'src/common/enum/all.enum';
import { Request } from 'express';
import { ReviewDoctorLeaveRequestDto } from './dto/review-doctor_leave.dto';
import {
  ResolveConflictDto,
  BulkResolveConflictsDto,
  CancelAllConflictsDto,
} from './dto/resolve-conflict.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('doctor-leave')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
export class DoctorLeaveController {
  constructor(private readonly service: DoctorLeaveService) {}

  // ═══════════════════════════════════════════════════════════════════════════
  // LEAVE CRUD
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Create a new leave request
   * Returns the leave with any detected appointment conflicts (GitHub-style)
   */
  @Post()
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    ...ALL_CLINIC_ROLES,
  )
  create(@Req() req: Request, @Body() dto: CreateDoctorLeaveRequestDto) {
    return this.service.create(dto, req.user);
  }

  /**
   * Get leave requests for the current doctor
   */
  @AuthorizedInHandler('own leave requests only (req.user.sub)')
  @Get()
  findForDoctor(
    @Req() req: Request,
    @Query(
      'status',
      new ParseEnumPipe(leave_request_status, { optional: true }),
    )
    status?: leave_request_status,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedPage = page ? parseInt(page, 10) : undefined;
    const parsedLimit = limit ? parseInt(limit, 10) : undefined;

    return this.service.findForDoctor(req.user?.sub, {
      status,
      page: Number.isNaN(parsedPage) ? undefined : parsedPage,
      limit: Number.isNaN(parsedLimit) ? undefined : parsedLimit,
    });
  }

  /**
   * Get leave requests for clinics owned by the current owner
   */
  @Scope(
    { kind: 'clinic', in: 'query', key: 'clinicId', optional: true },
    { kind: 'clinic', in: 'query', key: 'branchId', optional: true },
  )
  @Get('owner')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  findForOwner(
    @Req() req: Request,
    @Query(
      'status',
      new ParseEnumPipe(leave_request_status, { optional: true }),
    )
    status?: leave_request_status,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
    @Query('clinicId') clinicId?: string,
  ) {
    const parsedPage = page ? parseInt(page, 10) : undefined;
    const parsedLimit = limit ? parseInt(limit, 10) : undefined;

    return this.service.findForOwner(req.user?.sub, {
      status,
      page: Number.isNaN(parsedPage) ? undefined : parsedPage,
      limit: Number.isNaN(parsedLimit) ? undefined : parsedLimit,
      branchId,
      clinicId,
    });
  }

  /**
   * Get a single leave request with all conflicts
   */
  @Scope({ kind: 'doctor_leave' })
  @Get(':id')
  getLeaveWithConflicts(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.getLeaveWithConflicts(id);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // APPROVE / REJECT / CANCEL
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Approve a leave request
   *  Only PENDING requests can be approved
   *  Appointments and tickets in the leave are cancelled and the patients
   *  notified (see GET :id/impact for the list shown before approving)
   * 💰 Credits will be deducted upon approval
   */
  /** What approving would cancel: appointments + tickets of the doctor during the leave. */
  @Scope({ kind: 'doctor_leave' })
  @Get(':id/impact')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  impact(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.service.previewImpact(id, req.user?.sub);
  }

  @Scope({ kind: 'doctor_leave' })
  @Patch(':id/approve')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  approve(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.service.approve(id, req.user?.sub);
  }

  /**
   * Reject a leave request
   *  Only PENDING requests can be rejected
   */
  @Scope({ kind: 'doctor_leave' })
  @Patch(':id/reject')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  reject(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
    @Body() dto: ReviewDoctorLeaveRequestDto,
  ) {
    return this.service.reject(id, req.user?.sub, dto);
  }

  /**
   * Cancel a leave request (by doctor or owner)
   * 💰 If already approved, credits will be refunded
   */
  @Scope({ kind: 'doctor_leave' })
  @Patch(':id/cancel')
  cancel(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.service.cancel(id, req.user?.sub);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CONFLICT MANAGEMENT (GitHub-style)
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get all conflicts for a leave request
   * Returns conflicts with patient info and resolution status
   */
  @Scope({ kind: 'doctor_leave' })
  @Get(':id/conflicts')
  getConflicts(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.getConflicts(id);
  }

  /**
   * Refresh conflicts for a leave request
   * Re-detects conflicts if appointments were modified externally
   */
  @Scope({ kind: 'doctor_leave' })
  @Post(':id/conflicts/refresh')
  refreshConflicts(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.service.refreshConflicts(id);
  }

  /**
   * Resolve a single conflict
   * Options: CANCELLED, RESCHEDULED, REASSIGNED, WAIVED
   */
  @Scope({ kind: 'doctor_leave' })
  @Patch(':id/conflicts/:conflictId')
  resolveConflict(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('conflictId', new ParseUUIDPipe({ version: '4' }))
    conflictId: string,
    @Body() dto: ResolveConflictDto,
    @Req() req: Request,
  ) {
    return this.service.resolveConflict(id, conflictId, dto, req.user?.sub);
  }

  /**
   * Bulk resolve multiple conflicts at once
   */
  @Scope({ kind: 'doctor_leave' })
  @Patch(':id/conflicts')
  bulkResolveConflicts(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: BulkResolveConflictsDto,
    @Req() req: Request,
  ) {
    return this.service.bulkResolveConflicts(id, dto, req.user?.sub);
  }

  /**
   * Cancel all conflicting appointments at once
   * Convenient bulk operation for "cancel all and approve"
   */
  @Scope({ kind: 'doctor_leave' })
  @Post(':id/conflicts/cancel-all')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  cancelAllConflicts(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CancelAllConflictsDto,
    @Req() req: Request,
  ) {
    return this.service.cancelAllConflicts(id, dto, req.user?.sub);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CREDIT MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get credit balance for a doctor at a specific branch
   */
  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('credits/:doctorId/:branchId')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  getCreditBalance(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Req() req: Request,
  ) {
    return this.service.getCreditBalance(doctorId, branchId, req.user?.sub);
  }

  /**
   * Get credit transaction history
   */
  @Scope({ kind: 'clinic', key: 'branchId' })
  @Get('credits/:doctorId/:branchId/history')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  getCreditHistory(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Req() req: Request,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedPage = page ? parseInt(page, 10) : undefined;
    const parsedLimit = limit ? parseInt(limit, 10) : undefined;

    return this.service.getCreditHistory(
      doctorId,
      branchId,
      {
        page: Number.isNaN(parsedPage) ? undefined : parsedPage,
        limit: Number.isNaN(parsedLimit) ? undefined : parsedLimit,
      },
      req.user?.sub,
    );
  }

  /**
   * Add credits to a doctor (accrual, adjustment)
   */
  @Scope({ kind: 'clinic', key: 'branchId' })
  @Post('credits/:doctorId/:branchId/add')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  addCredits(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() body: { amount: number; reason: string },
    @Req() req: Request,
  ) {
    return this.service.addCredits(
      doctorId,
      branchId,
      body.amount,
      body.reason,
      req.user?.sub,
    );
  }

  /**
   * 📅 ERP: Manually trigger anniversary-based annual leave credit renewal for doctors.
   * Evaluates doctors whose join/creation anniversary is due as of the target date.
   * Safe to call multiple times — already-renewed cycles and maxed balances are skipped (idempotent).
   */
  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId', level: 'manage' })
  @Post('credits/renew-annual')
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  @Permissions(staff_permission.MANAGE_STAFF)
  renewAnnualCredits(
    @Query('clinicId') clinicId?: string,
    @Query('asOfDate') asOfDate?: string,
  ) {
    return this.service.renewAllDoctorAnnualCredits(
      asOfDate || new Date(),
      clinicId,
    );
  }
}
