import {
  CanActivate,
  ExecutionContext,
  Injectable,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { PatientAccessService } from 'src/patient/patient-access.service';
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
    // Provided where the guard runs globally (AppModule).
    @Optional() private readonly access?: PatientAccessService,
  ) {}

  /**
   * The facility whose subscription applies. An id named in the request (params, query, body,
   * x-clinic-id) only counts when the caller works there: a request that references another
   * facility, or tries to borrow another facility's active plan, is judged on the caller's own
   * facility (JWT active facility). A department resolves to its parent's subscription.
   */
  private async resolveContext(request: any) {
    const ids = this.resolveIds(request);
    const header = request?.headers?.['x-clinic-id'];
    if (!ids.clinicId && typeof header === 'string' && header.trim()) ids.clinicId = header.trim();
    const named = !!(ids.clinicId || ids.branchId || ids.doctorId);
    let res = await this.lifecycleService.resolveClinicIdAndSubscription(
      ids.clinicId,
      ids.branchId,
      ids.doctorId,
      request.user,
    );
    if (named && res.clinicId && this.access && request.user?.sub) {
      const mine = await this.access.canAccessClinic(request.user, res.clinicId).catch(() => false);
      if (!mine) {
        res = await this.lifecycleService.resolveClinicIdAndSubscription(null, null, null, request.user);
      }
    }
    return res;
  }

  private resolveIds(request: any): {
    clinicId: string | null;
    branchId: string | null;
    doctorId: string | null;
  } {
    const clinicId =
      request?.params?.clinicId ||
      request?.query?.clinicId ||
      request?.query?.clinic_id ||
      request?.body?.clinicId ||
      request?.body?.clinic_id ||
      request?.user?.clinicId;

    const branchId =
      request?.params?.branchId ||
      request?.query?.branchId ||
      request?.query?.branch_id ||
      request?.body?.branchId ||
      request?.body?.branch_id;

    const doctorId =
      request?.params?.doctorId ||
      request?.query?.doctorId ||
      request?.query?.doctor_id ||
      request?.body?.doctorId ||
      request?.body?.doctor_id;

    return {
      clinicId: typeof clinicId === 'string' ? clinicId.trim() : null,
      branchId: typeof branchId === 'string' ? branchId.trim() : null,
      doctorId: typeof doctorId === 'string' ? doctorId.trim() : null,
    };
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const skip = this.reflector.getAllAndOverride<boolean>(
      SKIP_SUBSCRIPTION_CHECK,
      [context.getHandler(), context.getClass()],
    );
    if (skip) return true;

    const request = context.switchToHttp().getRequest();
    // The role of the workspace in use: a staff member whose account role is USER works as staff.
    const userRole = request?.user?.activeRole ?? request?.user?.role;

    // Patients, regular users, and platform admins do not pay clinic SaaS subscriptions.
    const isExemptRole =
      userRole === role_type.PATIENT ||
      userRole === role_type.USER ||
      userRole === role_type.ADMIN ||
      userRole === role_type.SUPER_ADMIN ||
      userRole === 'PATIENT' ||
      userRole === 'USER' ||
      userRole === 'ADMIN' ||
      userRole === 'SUPER_ADMIN';

    if (isExemptRole) {
      // Optionally resolve subscription and clinicId for context without blocking
      try {
        const {
          clinicId: providedClinicId,
          branchId: providedBranchId,
          doctorId: providedDoctorId,
        } = this.resolveIds(request);

        // Context only (never blocks): the facility the patient is dealing with.
        const { clinicId, subscription } =
          await this.lifecycleService.resolveClinicIdAndSubscription(
            providedClinicId,
            providedBranchId,
            providedDoctorId,
            request.user,
          );
        if (clinicId) {
          request.clinicId = clinicId;
          request.subscription = subscription;
        }
      } catch (_) {
        // Non-blocking for exempt roles
      }
      return true;
    }

    // All clinic facility staff roles (including PHARMACY_OWNER, LAB_OWNER, RADIOLOGY_OWNER)
    // now go through subscription resolution. Each facility type has its own plan.

    const { clinicId, subscription } = await this.resolveContext(request);

    if (!clinicId) return true;

    // Attach to request for downstream guards/controllers
    request.subscription = subscription;
    request.clinicId = clinicId;

    // Resolve the effective plan (base + any clinic-specific overrides)
    // and attach it so SubscriptionPlanGuard can use it
    if (subscription && subscription.plan) {
      try {
        const effectivePlan = await this.lifecycleService.resolveEffectivePlan(
          clinicId,
          true,
        );
        if (effectivePlan) {
          // Attach effective plan data onto the subscription's plan for downstream guards
          request.subscription.effectivePlan = effectivePlan;
        }
      } catch (_) {
        // Non-critical: if override resolution fails, continue with base plan
      }
    }

    let isActuallyExpired = false;

    if (
      !subscription ||
      ![
        SubscriptionStatus.ACTIVE,
        SubscriptionStatus.TRIAL,
        SubscriptionStatus.GRACE,
      ].includes(subscription.status)
    ) {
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
        graceEnd.setDate(
          graceEnd.getDate() + (subscription.gracePeriodDays ?? 7),
        );
        if (new Date() > graceEnd) {
          isActuallyExpired = true;
        }
      }
    }

    if (isActuallyExpired) {
      throw new HttpException(
        {
          statusCode: HttpStatus.PAYMENT_REQUIRED,
          message:
            'Subscription expired or not found. Please renew to continue.',
          code: 'SUBSCRIPTION_EXPIRED',
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return true;
  }
}
