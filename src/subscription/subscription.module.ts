import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { ClinicSubscriptionEntity } from './entity/clinic_subscription.entity';
import { ClinicPlanOverrideEntity } from './entity/clinic_plan_override.entity';
import { JobExecutionLogEntity } from './entity/job_execution_log.entity';
import { SubscriptionService } from './subscription.service';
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
    ]),
    JwtModule,
  ],
  controllers: [SubscriptionController],
  providers: [SubscriptionService, SubscriptionGuard, SubscriptionCronService],
  exports: [SubscriptionService, SubscriptionGuard],
})
export class SubscriptionModule {}
