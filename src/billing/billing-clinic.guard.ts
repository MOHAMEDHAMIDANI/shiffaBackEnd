import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PatientAccessService } from 'src/patient/patient-access.service';

const BILLING_SCOPE_KEY = 'billing:scope';
type BillingScope = 'none' | 'platform-admin';

/** Route does not act on a facility (patient's own invoices, shared catalogs). */
export const BillingNoFacility = () => SetMetadata(BILLING_SCOPE_KEY, 'none');
/** Route changes data shared by every tenant: platform admins only. */
export const BillingPlatformAdmin = () =>
  SetMetadata(BILLING_SCOPE_KEY, 'platform-admin');

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves the facility a billing request acts on and enforces access.
 *
 * Precedence: `x-clinic-id` header (facility selected in the portal), then
 * `?clinicId=`, then `body.clinicId`, then the token's active facility. The
 * page's selection wins over a stale token, and every route gets a defined,
 * verified id, so a query can never run with an undefined clinic filter.
 *
 * Reads need facility membership. Writes need MANAGE_BILLING (owners and
 * managers have it implicitly).
 */
@Injectable()
export class BillingClinicGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: PatientAccessService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const scope = this.reflector.getAllAndOverride<BillingScope>(
      BILLING_SCOPE_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    const req = ctx.switchToHttp().getRequest();
    const user = req.user;
    if (!user?.sub) return false;

    if (scope === 'none') return true;
    if (scope === 'platform-admin') {
      if (this.access.isPlatformAdmin(user)) return true;
      throw new ForbiddenException('Platform administrators only');
    }

    const candidate =
      req.headers?.['x-clinic-id'] ||
      req.query?.clinicId ||
      req.body?.clinicId ||
      user.activeFacilityId ||
      user.clinicId;
    if (!candidate || !UUID_RE.test(String(candidate))) {
      throw new BadRequestException('Facility (x-clinic-id) is required');
    }
    const clinicId = await this.access.resolveToClinicId(String(candidate));

    if (!(await this.access.canAccessClinic(user, clinicId))) {
      throw new ForbiddenException('No access to this facility');
    }
    const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (
      isWrite &&
      !(await this.access.hasFacilityPermission(user, clinicId, 'MANAGE_BILLING'))
    ) {
      throw new ForbiddenException('Billing permission (MANAGE_BILLING) required');
    }

    req.billingClinicId = clinicId;
    return true;
  }
}

/** The facility id verified by BillingClinicGuard. */
export const BillingClinicId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string =>
    ctx.switchToHttp().getRequest().billingClinicId,
);
