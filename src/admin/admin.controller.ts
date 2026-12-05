import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  SetMetadata,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { SubscriptionRenewalService } from 'src/subscription/subscription-renewal.service';
import {
  ConfirmPaymentDto,
  RecordPaymentDto,
  RejectDto,
} from 'src/subscription/dto/renewal.dto';
import { AdminAnalyticsService } from './admin-analytics.service';
import {
  PLAN_FEATURE_KEYS,
  PLAN_FEATURES,
  PLAN_TIER_DEFAULTS,
} from 'src/subscription/plan-defaults';
import { AdminAuditInterceptor } from './audit/admin-audit.interceptor';
import { AdminDirectoryService } from './admin-directory.service';
import { AdminUsersService } from './admin-users.service';
import { AdminAnnouncementsService } from './admin-announcements.service';
import { AdminSupportService } from './admin-support.service';
import { AdminApplicationsService } from './admin-applications.service';
import {
  AnnouncementDto,
  ApproveApplicationDto,
  MakeOwnerDoctorDto,
  CreateAdminDto,
  CreateOwnerDto,
  FacilityStatusDto,
  SetActiveDto,
  SetVerifiedDto,
  SuspendDto,
  UpdateOwnerDto,
  UpdateSubscriptionDto,
} from './dto/admin.dto';

/** Platform back-office. Every route is for ADMIN / SUPER_ADMIN only. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN, role_type.ADMIN)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@UseInterceptors(AdminAuditInterceptor)
export class AdminController {
  constructor(
    private readonly analytics: AdminAnalyticsService,
    private readonly directory: AdminDirectoryService,
    private readonly applications: AdminApplicationsService,
    private readonly renewals: SubscriptionRenewalService,
    private readonly users: AdminUsersService,
    private readonly announcements: AdminAnnouncementsService,
    private readonly support: AdminSupportService,
  ) {}

  // ─── Dashboard ─────────────────────────────────────────────────────────

  @Get('kpis')
  kpis(@Query('from') from?: string, @Query('to') to?: string) {
    return this.analytics.getKpis(from, to);
  }

  /** Default limits and features per plan type (pre-fill for new plans). */
  @Get('plan-defaults')
  planDefaults() {
    return {
      tiers: PLAN_TIER_DEFAULTS,
      features: PLAN_FEATURE_KEYS,
      catalog: PLAN_FEATURES,
    };
  }

  @Get('badges')
  badges() {
    return this.analytics.getBadges();
  }

  // ─── Applications ──────────────────────────────────────────────────────

  @Get('applications')
  listApplications(@Query() q: any) {
    return this.applications.list(q);
  }

  @Get('applications/subdomain-available')
  subdomainAvailable(@Query('subdomain') subdomain: string) {
    return this.applications.subdomainAvailable(subdomain || '');
  }

  @Get('applications/:id')
  getApplication(@Param('id', ParseUUIDPipe) id: string) {
    return this.applications.get(id);
  }

  @Post('applications/:id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveApplicationDto,
    @Req() req: any,
  ) {
    return this.applications.approve(id, req.user.sub, dto);
  }

  @Post('applications/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
    @Req() req: any,
  ) {
    return this.applications.reject(id, req.user.sub, dto.reason);
  }

  @Post('applications/:id/reopen')
  reopen(@Param('id', ParseUUIDPipe) id: string) {
    return this.applications.reopen(id);
  }

  // ─── Facilities & subscriptions ────────────────────────────────────────

  @Get('facilities')
  listFacilities(@Query() q: any) {
    return this.directory.listFacilities(q);
  }

  @Get('facilities/:id')
  getFacility(@Param('id', ParseUUIDPipe) id: string) {
    return this.directory.getFacility(id);
  }

  @Patch('facilities/:id/status')
  setFacilityStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FacilityStatusDto,
  ) {
    return this.directory.setFacilityStatus(id, dto.action);
  }

  @Patch('facilities/:id/subscription')
  updateSubscription(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSubscriptionDto,
  ) {
    return this.directory.updateSubscription(id, dto);
  }

  /** Record a payment received outside the app and extend right away. */
  @Post('facilities/:id/payments')
  recordPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPaymentDto,
    @Req() req: any,
  ) {
    return this.renewals.recordPayment(id, req.user.sub, dto);
  }

  // ─── Renewal requests / payments ───────────────────────────────────────

  @Get('renewals')
  listRenewals(@Query() q: any) {
    return this.renewals.listPayments(q);
  }

  @Post('renewals/:id/confirm')
  confirmRenewal(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmPaymentDto,
    @Req() req: any,
  ) {
    return this.renewals.confirmPayment(id, req.user.sub, dto);
  }

  @Post('renewals/:id/reject')
  rejectRenewal(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
    @Req() req: any,
  ) {
    return this.renewals.rejectPayment(id, req.user.sub, dto.reason);
  }

  // ─── Owners ────────────────────────────────────────────────────────────

  @Get('owners')
  listOwners(@Query() q: any) {
    return this.directory.listOwners(q);
  }

  @Post('owners')
  async createOwner(@Body() dto: CreateOwnerDto) {
    const { role, businessLicense, maxClinics, ...person } = dto;
    const user = await this.directory.createOwnerAccount(person, role, {
      businessLicense,
      maxClinics,
    });
    return {
      id: user.id,
      email: user.email,
      phoneNumber: user.phoneNumber,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
    };
  }

  /** The owner becomes a doctor of one of his clinics (one portal: owner & doctor). */
  @Post('owners/:userId/make-doctor')
  makeOwnerDoctor(@Param('userId', ParseUUIDPipe) userId: string, @Body() dto: MakeOwnerDoctorDto) {
    return this.applications.makeOwnerDoctor(userId, dto.clinicId, dto.specialization);
  }

  @Patch('owners/:userId')
  updateOwner(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateOwnerDto,
  ) {
    return this.directory.updateOwner(userId, dto);
  }

  // ─── Users (all accounts) ──────────────────────────────────────────────

  @Get('users')
  listUsers(@Query() q: any) {
    return this.users.list(q);
  }

  /** Kept for the Owners / Admins pages: inactive = suspended by the platform. */
  @Patch('users/:id/active')
  async setUserActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
    @Req() req: any,
  ) {
    if (dto.isActive) await this.users.unsuspend(req.user, id);
    else await this.users.suspend(req.user, id);
    return { id, isActive: dto.isActive };
  }

  @Post('users/:id/suspend')
  suspendUser(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendDto,
    @Req() req: any,
  ) {
    return this.users.suspend(req.user, id, dto.reason);
  }

  @Post('users/:id/unsuspend')
  unsuspendUser(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.users.unsuspend(req.user, id);
  }

  @Post('users/:id/revoke-sessions')
  revokeSessions(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.users.revokeSessions(req.user, id);
  }

  @Post('users/:id/reset-password')
  resetPassword(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    return this.users.resetPassword(req.user, id);
  }

  // ─── Doctors ───────────────────────────────────────────────────────────

  @Get('doctors')
  listDoctors(@Query() q: any) {
    return this.directory.listDoctors(q);
  }

  @Patch('doctors/:id/verify')
  verifyDoctor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetVerifiedDto,
  ) {
    return this.directory.setDoctorVerified(id, dto.verified);
  }

  // ─── Announcements ─────────────────────────────────────────────────────

  @Get('announcements')
  listAnnouncements(@Query('page') page?: string) {
    return this.announcements.list(Number(page) || 1);
  }

  @Post('announcements/preview')
  previewAnnouncement(@Body() dto: AnnouncementDto) {
    return this.announcements.preview(dto as any);
  }

  @Post('announcements')
  sendAnnouncement(@Body() dto: AnnouncementDto, @Req() req: any) {
    return this.announcements.create(dto as any, req.user.sub);
  }

  // ─── Support chat ──────────────────────────────────────────────────────

  /** Join every facility support conversation (called when the admin opens the inbox). */
  @Post('support/join')
  joinSupport(@Req() req: any) {
    return this.support.joinAll(req.user.sub);
  }

  @Post('support/facility/:id')
  async supportWithFacility(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: any,
  ) {
    const conv = await this.support.startWithFacility(id, req.user.sub);
    return { conversationId: conv.id };
  }

  // ─── Admin accounts (super admin) ──────────────────────────────────────

  @Get('admins')
  listAdmins() {
    return this.directory.listAdmins();
  }

  @Post('admins')
  createAdmin(@Body() dto: CreateAdminDto, @Req() req: any) {
    if (req.user?.role !== role_type.SUPER_ADMIN) {
      throw new ForbiddenException(
        'Only a super admin can create admin accounts',
      );
    }
    const { role, ...person } = dto;
    return this.directory.createAdmin(person, role);
  }
}
