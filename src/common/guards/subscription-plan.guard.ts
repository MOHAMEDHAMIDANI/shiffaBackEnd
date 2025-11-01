import { CanActivate, ExecutionContext, Injectable, ForbiddenException } from '@nestjs/common';
import { SubscriptionPlan } from '../enum/all.enum';

@Injectable()
export class SubscriptionPlanGuard implements CanActivate {
  constructor(private readonly allowedPlans: SubscriptionPlan[]) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const clinic = request.user?.clinic || request.user;
    if (!clinic || !this.allowedPlans.includes(clinic.subscriptionPlan)) {
      throw new ForbiddenException('Your subscription plan does not allow access to this feature.');
    }
    return true;
  }
} 