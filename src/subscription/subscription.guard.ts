import {
  CanActivate,
  ExecutionContext,
  Injectable,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';
import { IS_PUBLIC_KEY } from 'src/common/decorators/public.decorator';
import { SubscriptionStatus, role_type } from 'src/common/enum/all.enum';

export const SKIP_SUBSCRIPTION_CHECK = 'skipSubscriptionCheck';

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly lifecycleService: SubscriptionLifecycleService,
    private readonly reflector: Reflector,
  ) {}

  private resolveIds(request: any): { clinicId: string | null; branchId: string | null; doctorId: string | null } {
    const clinicId = request?.params?.clinicId ||
                     request?.query?.clinicId ||
                     request?.query?.clinic_id ||
                     request?.body?.clinicId ||
                     request?.body?.clinic_id ||
                     request?.user?.clinicId;

    const branchId = request?.params?.branchId ||
                     request?.query?.branchId ||
                     request?.query?.branch_id ||
                     request?.body?.branchId ||
                     request?.body?.branch_id;

    const doctorId = request?.params?.doctorId ||
                     request?.query?.doctorId ||
                     request?.query?.doctor_id ||
                     request?.body?.doctorId ||
                     request?.body?.doctor_id;

    return { 
      clinicId: typeof clinicId === 'string' ? clinicId.trim() : null,
      branchId: typeof branchId === 'string' ? branchId.trim() : null,
      doctorId: typeof doctorId === 'string' ? doctorId.trim() : null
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
    const userRole = request?.user?.role;

    // Pharmacy and Lab roles operate outside the Clinic subscription model
    const isBypassedRole = [
      role_type.PHARMACY_OWNER,
      role_type.PHARMACIST,
      role_type.LAB_OWNER,
      role_type.LAB_TECHNICIAN,
    ].includes(userRole);

    if (isBypassedRole) return true;

    const { clinicId: providedClinicId, branchId: providedBranchId, doctorId: providedDoctorId } = this.resolveIds(request);

    const { clinicId, subscription } = await this.lifecycleService.resolveClinicIdAndSubscription(
      providedClinicId,
      providedBranchId,
      providedDoctorId,
      request.user
    );

    if (!clinicId) return true;

    // Attach to request for downstream guards/controllers
    request.subscription = subscription;
    request.clinicId = clinicId;

    // Resolve the effective plan (base + any clinic-specific overrides)
    // and attach it so SubscriptionPlanGuard can use it
    if (subscription && subscription.plan) {
      try {
        const effectivePlan = await this.lifecycleService.resolveEffectivePlan(clinicId, true);
        if (effectivePlan) {
          // Attach effective plan data onto the subscription's plan for downstream guards
          request.subscription.effectivePlan = effectivePlan;
        }
      } catch (_) {
        // Non-critical: if override resolution fails, continue with base plan
      }
    }

    let isActuallyExpired = false;

    if (!subscription || ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL, SubscriptionStatus.GRACE].includes(subscription.status)) {
      isActuallyExpired = true;
    } else {
      let baseDate: Date | null = null;
      if (subscription.endDate) {
        baseDate = new Date(subscription.endDate);
      } else if (subscription.trialEndsAt) {
        baseDate = new Date(subscription.trialEndsAt);
      }

      if (baseDate) {
        const graceEnd = new Date(baseDate);
        graceEnd.setDate(graceEnd.getDate() + (subscription.gracePeriodDays ?? 7));
        if (new Date() > graceEnd) {
          isActuallyExpired = true;
        }
      }
    }

    if (isActuallyExpired) {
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
