import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
import { AdminInsightsService, parseRange } from './admin-insights.service';
import { AdminAuditService } from './audit/admin-audit.service';
import { AdminSystemService } from './admin-system.service';
import { AdminAuditInterceptor } from './audit/admin-audit.interceptor';

/** Read-only analytics and 360° drill-downs for platform admins. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN, role_type.ADMIN)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@UseInterceptors(AdminAuditInterceptor)
export class AdminInsightsController {
  constructor(
    private readonly insights: AdminInsightsService,
    private readonly audit: AdminAuditService,
    private readonly system: AdminSystemService,
  ) {}

  @Get('insights')
  platform(@Query('from') from?: string, @Query('to') to?: string) {
    return this.insights.platformActivity(parseRange(from, to));
  }

  @Get('analytics')
  analytics(@Query('months') months?: string) {
    return this.insights.analytics(Number(months) || 12);
  }

  @Get('owners/:userId')
  owner(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.insights.owner(userId);
  }

  @Get('facilities/:id/activity')
  facilityActivity(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.insights.facilityActivity(id, parseRange(from, to));
  }

  @Get('facilities/:id/staff')
  facilityStaff(@Param('id', ParseUUIDPipe) id: string) {
    return this.insights.facilityStaff(id);
  }

  @Get('facilities/:id/patients')
  facilityPatients(@Param('id', ParseUUIDPipe) id: string, @Query() q: any) {
    return this.insights.facilityPatients(id, q);
  }

  @Get('facilities/:id/appointments')
  facilityAppointments(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: any,
  ) {
    return this.insights.facilityAppointments(id, q);
  }

  @Get('doctors/:id')
  doctor(@Param('id', ParseUUIDPipe) id: string) {
    return this.insights.doctor(id);
  }

  /** A person's account and activity (metadata only). Every view is audited. */
  @Get('users/:id')
  async user(@Param('id', ParseUUIDPipe) id: string, @Req() req: any) {
    const data = await this.insights.user(id);
    await this.audit.record({
      actorId: req.user?.sub,
      actorRole: req.user?.role,
      action: 'VIEW_USER_360',
      targetType: 'users',
      targetId: id,
      ip: req.ip ?? null,
      statusCode: 200,
    });
    return data;
  }

  @Get('audit')
  auditLog(@Query() q: any) {
    return this.audit.list(q);
  }

  @Get('staff-audit')
  staffAudit(@Query() q: any) {
    return this.system.staffAudit(q);
  }

  @Get('jobs')
  jobs() {
    return this.system.jobs();
  }

  @Get('system')
  health() {
    return this.system.health();
  }
}
