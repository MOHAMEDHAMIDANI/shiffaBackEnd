import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ClinicApplication } from 'src/clinic_application/entity/clinic_application.entity';
import { ClinicModule } from 'src/clinic/clinic.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { NotificationModule } from 'src/notification/notification.module';
import { AdminController } from './admin.controller';
import { AdminInsightsController } from './admin-insights.controller';
import { AdminInsightsService } from './admin-insights.service';
import { AdminUsersService } from './admin-users.service';
import { AdminCatalogService } from './admin-catalog.service';
import { AdminCatalogController } from './admin-catalog.controller';
import { AdminModerationService } from './admin-moderation.service';
import { AdminAnnouncementsService } from './admin-announcements.service';
import { AnnouncementEntity } from './entity/announcement.entity';
import { AdminSupportService } from './admin-support.service';
import { AdminSystemService } from './admin-system.service';
import { SupportController } from './support.controller';
import { AdminModerationController } from './admin-moderation.controller';
import { AdminAuditLogEntity } from './entity/admin_audit_log.entity';
import { AdminAuditService } from './audit/admin-audit.service';
import { AdminAuditInterceptor } from './audit/admin-audit.interceptor';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminDirectoryService } from './admin-directory.service';
import { AdminApplicationsService } from './admin-applications.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicApplication,
      AdminAuditLogEntity,
      AnnouncementEntity,
    ]),
    JwtModule,
    ClinicModule,
    SubscriptionModule,
    NotificationModule,
  ],
  controllers: [
    AdminController,
    AdminInsightsController,
    AdminCatalogController,
    AdminModerationController,
    SupportController,
  ],
  providers: [
    AdminAnalyticsService,
    AdminDirectoryService,
    AdminApplicationsService,
    AdminInsightsService,
    AdminUsersService,
    AdminCatalogService,
    AdminModerationService,
    AdminAnnouncementsService,
    AdminSupportService,
    AdminSystemService,
    AdminAuditService,
    AdminAuditInterceptor,
  ],
  exports: [AdminAuditService],
})
export class AdminModule {}
