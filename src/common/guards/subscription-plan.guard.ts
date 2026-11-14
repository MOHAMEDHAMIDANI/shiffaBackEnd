import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_FEATURE_KEY } from '../decorators/require-feature.decorator';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { role_type } from 'src/common/enum/all.enum';

/**
 * SubscriptionPlanGuard — Feature-Flag Based Gate
 *
 * Enforces access control based on the plan's `features` map rather than
 * the plan tier name. This means any plan that has `features.X = true` can
 * access the endpoint decorated with `@RequireFeature('X')`, regardless of
 * what tier the plan is called.
 *
 * Run ORDER: this guard must run AFTER SubscriptionGuard (which resolves and
 * attaches `request.subscription`).
 *
 * If no `@RequireFeature` is set on the handler/class, access is allowed.
 * If `@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)` is set, this guard is skipped.
 */
@Injectable()
export class SubscriptionPlanGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // If SKIP_SUBSCRIPTION_CHECK is set, skip entirely
    const skip = this.reflector.getAllAndOverride<boolean>(
      SKIP_SUBSCRIPTION_CHECK,
      [context.getHandler(), context.getClass()],
    );
    if (skip) return true;

    const requiredFeature = this.reflector.getAllAndOverride<string>(
      REQUIRE_FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );

    // No feature requirement set → allow through
    if (!requiredFeature) return true;

    const request = context.switchToHttp().getRequest();
    const userRole = request?.user?.role;
    if (
      userRole === role_type.PATIENT ||
      userRole === role_type.USER ||
      userRole === role_type.ADMIN ||
      userRole === role_type.SUPER_ADMIN ||
      userRole === 'PATIENT' ||
      userRole === 'USER' ||
      userRole === 'ADMIN' ||
      userRole === 'SUPER_ADMIN'
    ) {
      return true;
    }

    const subscription = request.subscription;

    // Block if no subscription is resolved at all
    if (!subscription || !subscription.plan) {
      throw new ForbiddenException(
        `This feature requires an active subscription. Please subscribe to a plan that includes "${requiredFeature}".`,
      );
    }

    const features: Record<string, boolean> =
      // Check effective plan first (with overrides), fall back to base plan
      subscription.effectivePlan?.features ?? subscription.plan?.features ?? {};

    if (features[requiredFeature] !== true) {
      throw new ForbiddenException(
        `Your current plan does not include the "${requiredFeature}" feature. Please upgrade to access this.`,
      );
    }

    return true;
  }
}
