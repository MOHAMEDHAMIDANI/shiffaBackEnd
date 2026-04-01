import {
  CanActivate,
  ExecutionContext,
  Injectable,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionService } from './subscription.service';
import { IS_PUBLIC_KEY } from 'src/common/decorators/public.decorator';
import { SubscriptionStatus } from 'src/common/enum/all.enum';

export const SKIP_SUBSCRIPTION_CHECK = 'skipSubscriptionCheck';

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly subscriptionService: SubscriptionService,
    private readonly reflector: Reflector,
  ) {}

  private resolveIds(request: any): { clinicId: string | null; branchId: string | null } {
    const clinicId = request?.user?.clinicId || 
                     request?.params?.clinicId || 
                     request?.query?.clinicId || 
                     request?.body?.clinicId || 
                     request?.body?.clinic_id;
                     
    const branchId = request?.params?.branchId || 
                     request?.query?.branchId || 
                     request?.body?.branchId || 
                     request?.body?.branch_id;

    return { 
      clinicId: typeof clinicId === 'string' ? clinicId.trim() : null,
      branchId: typeof branchId === 'string' ? branchId.trim() : null 
    };
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_SUBSCRIPTION_CHECK, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const request = context.switchToHttp().getRequest();
    const { clinicId: providedClinicId, branchId: providedBranchId } = this.resolveIds(request);
    
    // If we have neither, we assume this is not a clinic-scoped action OR 
    // it's an action where clinicId will be determined later (e.g., login).
    // In a "strictly secure" mode, we might want to throw if a role requires a clinicId.
    if (!providedClinicId && !providedBranchId) return true;

    const { clinicId, subscription } = await this.subscriptionService.resolveClinicIdAndSubscription(
      providedClinicId,
      providedBranchId
    );

    if (!clinicId) return true;

    // Attach to request for downstream guards/controllers
    request.subscription = subscription;
    request.clinicId = clinicId;

    if (!subscription || ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(subscription.status)) {
      throw new HttpException(
        {
          statusCode: HttpStatus.PAYMENT_REQUIRED,
          message: 'Subscription expired or not found. Please renew to continue.',
          code: 'SUBSCRIPTION_EXPIRED',
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return true;
  }
}
