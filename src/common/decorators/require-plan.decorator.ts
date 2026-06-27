import { SetMetadata } from '@nestjs/common';
import { SubscriptionPlanTier } from '../enum/all.enum';

export const REQUIRE_PLAN_KEY = 'requirePlan';
export const RequirePlan = (plans: SubscriptionPlanTier[]) =>
  SetMetadata(REQUIRE_PLAN_KEY, plans);
