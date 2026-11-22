import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { FacilityType, role_type } from 'src/common/enum/all.enum';

export const REQUIRE_FACILITY_TYPE_KEY = 'requireFacilityType';

/**
 * Restrict a controller / route to some facility types (e.g. beds and
 * inpatient stays are hospital-only). An internal facility counts as its
 * parent's type too, so a hospital's internal pharmacy is "in" the hospital.
 * On one route of a restricted controller, `@RequireFacilityType()` with no
 * type lifts the restriction (e.g. reading a patient's history).
 */
export const RequireFacilityType = (...types: FacilityType[]) =>
  SetMetadata(REQUIRE_FACILITY_TYPE_KEY, types);

/**
 * Runs after SubscriptionGuard, which resolves `request.clinicId` (from the
 * route / body / the user's active facility). Platform admins always pass.
 */
@Injectable()
export class FacilityTypeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const types = this.reflector.getAllAndOverride<FacilityType[]>(
      REQUIRE_FACILITY_TYPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!types?.length) return true;

    const request = context.switchToHttp().getRequest();
    const role = request?.user?.role;
    if (role === role_type.ADMIN || role === role_type.SUPER_ADMIN) return true;

    const facilityId: string | undefined =
      request?.clinicId || request?.user?.activeFacilityId || request?.user?.clinicId;
    const actual = facilityId ? await this.typesOf(facilityId) : [];
    if (actual.some((t) => types.includes(t))) return true;

    throw new ForbiddenException({
      code: 'FACILITY_TYPE_NOT_ALLOWED',
      message: `This feature is only available for: ${types.join(', ')}`,
    });
  }

  /** Facility type of a clinic (or of a branch's clinic) and of its parent. */
  private async typesOf(id: string): Promise<FacilityType[]> {
    const [row] = await this.dataSource.query(
      `SELECT c.facility_type AS own, p.facility_type AS parent
         FROM clinic c
         LEFT JOIN clinic p ON p.id = c.parent_clinic_id
        WHERE c.id = $1 OR c.id = (SELECT clinic_id FROM clinic_branch WHERE id = $1)
        LIMIT 1`,
      [id],
    );
    return [row?.own, row?.parent].filter(Boolean);
  }
}
