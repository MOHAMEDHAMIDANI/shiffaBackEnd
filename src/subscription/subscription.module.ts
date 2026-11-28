import { AdminAuditLogEntity } from 'src/admin/entity/admin_audit_log.entity';
import { AdminAuditService } from 'src/admin/audit/admin-audit.service';
import { AdminAuditInterceptor } from 'src/admin/audit/admin-audit.interceptor';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { ClinicSubscriptionEntity } from './entity/clinic_subscription.entity';
import { ClinicPlanOverrideEntity } from './entity/clinic_plan_override.entity';
import { JobExecutionLogEntity } from './entity/job_execution_log.entity';
import { SubscriptionPaymentEntity } from './entity/subscription_payment.entity';
import { SubscriptionRenewalService } from './subscription-renewal.service';
import { PlanService } from './plan.service';
import { ClinicContextService } from './clinic-context.service';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';
import { SubscriptionSeeder } from './subscription-seeder';
import { SubscriptionGuard } from './subscription.guard';
import { SubscriptionCronService } from './subscription_cron.service';
import { SubscriptionController } from './subscription.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SubscriptionPlanEntity,
      ClinicSubscriptionEntity,
      ClinicPlanOverrideEntity,
      JobExecutionLogEntity,
      SubscriptionPaymentEntity,
      AdminAuditLogEntity,
    ]),
    JwtModule,
  ],
  controllers: [SubscriptionController],
  providers: [
    // Admin changes to plans / subscriptions are written to the admin audit log.
    AdminAuditService,
    AdminAuditInterceptor,
    PlanService,
    ClinicContextService,
    SubscriptionLifecycleService,
    SubscriptionSeeder,
    SubscriptionGuard,
    SubscriptionCronService,
    SubscriptionRenewalService,
  ],
  exports: [
    SubscriptionRenewalService,
    PlanService,
    ClinicContextService,
    SubscriptionLifecycleService,
    SubscriptionGuard,
  ],
})
export class SubscriptionModule {}
