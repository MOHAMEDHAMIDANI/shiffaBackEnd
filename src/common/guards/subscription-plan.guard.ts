import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionPlanTier } from '../enum/all.enum';
import { REQUIRE_PLAN_KEY } from '../decorators/require-plan.decorator';

@Injectable()
export class SubscriptionPlanGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPlans = this.reflector.getAllAndOverride<
      SubscriptionPlanTier[]
    >(REQUIRE_PLAN_KEY, [context.getHandler(), context.getClass()]);

    // If no plan is required, allow access
    if (!requiredPlans || requiredPlans.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const userRole = request?.user?.role;

    // Bypass for Pharmacy and Lab roles
    if (
      ['PHARMACY_OWNER', 'PHARMACIST', 'LAB_OWNER', 'LAB_TECHNICIAN'].includes(
        userRole,
      )
    ) {
      return true;
    }

    const subscription = request.subscription;

    // Subscription should have been resolved by SubscriptionGuard
    if (!subscription || !subscription.plan) {
      throw new ForbiddenException(
        'A valid subscription plan is required to access this feature.',
      );
    }

    if (!requiredPlans.includes(subscription.plan.tier)) {
      throw new ForbiddenException(
        `This feature requires one of the following plans: ${requiredPlans.join(', ')}. Your current plan is ${subscription.plan.tier}.`,
      );
    }

    return true;
  }
}
