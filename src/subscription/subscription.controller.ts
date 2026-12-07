import { AdminAuditInterceptor } from 'src/admin/audit/admin-audit.interceptor';
import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Patch,
  Delete,
  Query,
  UseGuards,
  Body,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { PlanService } from './plan.service';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';
import { GetUserClinicId } from 'src/common/decorators/user.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { role_type } from 'src/common/enum/all.enum';
import { SKIP_SUBSCRIPTION_CHECK } from './subscription.guard';
import { SetMetadata } from '@nestjs/common';
import { CreatePlanDto } from './dto/create-plan.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { CreateClinicOverrideDto } from './dto/create-clinic-override.dto';
import { UpdateClinicOverrideDto } from './dto/update-clinic-override.dto';
import { SubscriptionRenewalService } from './subscription-renewal.service';
import { RenewalRequestDto } from './dto/renewal.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@ApiTags('Subscription')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@Controller('subscription')
@AuthorizedInHandler('resolveManagedClinicId (owner / manager) for renewals, plans are public reference data')
export class SubscriptionController {
  constructor(
    private readonly planService: PlanService,
    private readonly lifecycleService: SubscriptionLifecycleService,
    private readonly renewalService: SubscriptionRenewalService,
  ) {}

  // ─── Renewal (facility side) ────────────────────────────────────────────

  @Get('renewal-info')
  @ApiOperation({
    summary: 'Plan, price, end date and payment instructions for renewing the current facility',
  })
  async getRenewalInfo(@Req() req: any, @Query('clinicId') clinicId?: string) {
    const id = await this.renewalService.resolveManagedClinicId(req.user, clinicId);
    return this.renewalService.getRenewalInfo(id);
  }

  @Post('renewal-requests')
  @UseInterceptors(FileInterceptor('receipt', { limits: { fileSize: 8 * 1024 * 1024 } }))
  @ApiOperation({ summary: 'Send a renewal request (with optional payment receipt)' })
  async createRenewalRequest(
    @Req() req: any,
    @Body() dto: RenewalRequestDto,
    @UploadedFile() receipt?: Express.Multer.File,
  ) {
    const id = await this.renewalService.resolveManagedClinicId(req.user, dto.clinicId);
    return this.renewalService.createRenewalRequest(id, req.user.sub, dto, receipt);
  }

  @Post('renewal-requests/:id/cancel')
  @ApiOperation({ summary: 'Cancel my pending renewal request' })
  async cancelRenewalRequest(
    @Req() req: any,
    @Param('id') paymentId: string,
    @Query('clinicId') clinicId?: string,
  ) {
    const id = await this.renewalService.resolveManagedClinicId(req.user, clinicId);
    return this.renewalService.cancelOwnRequest(id, paymentId);
  }

  // ─── Clinic Subscription Status ─────────────────────────────────────────

  @Scope({ kind: 'clinic', in: 'context' })
  @Get('status')
  @ApiOperation({ summary: 'Get subscription status for a clinic' })
  getStatus(
    @GetUserClinicId() clinicIdFromToken: string,
    @Query('clinicId') clinicIdFromQuery?: string,
  ) {
    const clinicId = clinicIdFromToken || clinicIdFromQuery;
    if (!clinicId) throw new BadRequestException('clinicId is required');
    return this.lifecycleService.getSubscription(clinicId);
  }

  // ─── Plan CRUD (Admin only) ─────────────────────────────────────────────

  @Get('plans')
  @ApiOperation({ summary: 'List all active subscription plans' })
  getPlans() {
    return this.lifecycleService.listActivePlans();
  }

  @Get('plans/all')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] List all plans including inactive ones' })
  getAllPlans() {
    return this.planService.listAllPlans();
  }

  @Get('plans/:id')
  @ApiOperation({ summary: 'Get a single subscription plan by ID' })
  getPlan(@Param('id') id: string) {
    return this.planService.getPlanById(id);
  }

  @Post('plans')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] Create a new subscription plan' })
  createPlan(@Body() dto: CreatePlanDto) {
    return this.planService.createPlan(dto);
  }

  @Patch('plans/:id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] Update a subscription plan' })
  updatePlan(@Param('id') id: string, @Body() dto: UpdatePlanDto) {
    return this.planService.updatePlan(id, dto);
  }

  @Delete('plans/:id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({
    summary: '[Admin] Soft-delete or remove a subscription plan',
  })
  deletePlan(@Param('id') id: string) {
    return this.lifecycleService.deletePlan(id);
  }

  // ─── Clinic Plan Overrides (Admin only) ─────────────────────────────────

  @Post('clinic-overrides')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] Create a clinic-specific plan override' })
  createClinicOverride(@Body() dto: CreateClinicOverrideDto) {
    return this.planService.createClinicOverride(dto);
  }

  @Get('clinic-overrides/detail/:id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] Get a single override by ID' })
  getOverrideById(@Param('id') id: string) {
    return this.planService.getOverrideById(id);
  }

  @Get('clinic-overrides/:clinicId')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] List all overrides for a clinic' })
  getClinicOverrides(@Param('clinicId') clinicId: string) {
    return this.planService.getClinicOverrides(clinicId);
  }

  @Patch('clinic-overrides/:id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] Update a clinic plan override' })
  updateClinicOverride(
    @Param('id') id: string,
    @Body() dto: UpdateClinicOverrideDto,
  ) {
    return this.planService.updateClinicOverride(id, dto);
  }

  @Delete('clinic-overrides/:id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({
    summary: '[Admin] Remove a clinic plan override (reverts to base plan)',
  })
  deleteClinicOverride(@Param('id') id: string) {
    return this.planService.deleteClinicOverride(id);
  }

  // ─── Effective Plan (resolved base + overrides) ─────────────────────────

  @Scope({ kind: 'clinic' })
  @Get('effective-plan/:clinicId')
  @ApiOperation({
    summary:
      'Get the effective (resolved) plan for a clinic. Price hidden for non-admins.',
  })
  getEffectivePlan(@Param('clinicId') clinicId: string, @Req() req: any) {
    const isAdmin =
      req.user?.role === role_type.ADMIN ||
      req.user?.role === role_type.SUPER_ADMIN;
    return this.lifecycleService.resolveEffectivePlan(clinicId, isAdmin);
  }

  // ─── Admin Actions ──────────────────────────────────────────────────────

  /**
   * Manual activation: mark a clinic as paid for 1 year.
   * Intended for admin backoffice until payment provider is integrated.
   */
  @Post('mark-paid/:clinicId')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({
    summary: '[Admin] Mark a clinic subscription as paid for one year',
  })
  markPaid(@Param('clinicId') clinicId: string) {
    return this.lifecycleService.markPaidForOneYear(clinicId);
  }

  /**
   * Assign a specific plan to a clinic's subscription.
   */
  @Post('assign-plan/:clinicId/:planId')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @UseInterceptors(AdminAuditInterceptor)
  @ApiOperation({ summary: '[Admin] Assign a specific plan to a clinic' })
  assignPlan(
    @Param('clinicId') clinicId: string,
    @Param('planId') planId: string,
  ) {
    return this.lifecycleService.assignPlanToClinic(clinicId, planId);
  }
}
