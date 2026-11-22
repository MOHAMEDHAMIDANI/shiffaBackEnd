import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { FacilityType, staff_permission } from 'src/common/enum/all.enum';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { getEffectiveStaffPermissions } from 'src/common/permissions/staff-permission-catalog';

/**
 * Pharmacy-module authorization.
 *
 * Unlike the generic staff PermissionsGuard (which accepts a staff record at
 * *any* clinic when no clinicId is sent), this guard resolves ONE pharmacy and
 * checks permissions against that pharmacy only:
 *
 *   clinicId = JWT activeFacilityId (when the active facility is a PHARMACY/HOSPITAL)
 *              else the `clinic-id` header (owner managing several pharmacies)
 *
 * Owners / clinic admins of that pharmacy get every permission. Staff need at
 * least one of the permissions declared with @PharmacyPermission(...).
 * The resolved context is attached as `req.pharmacy` (see @PharmacyCtx()).
 */

export const PHARMACY_PERMISSIONS_KEY = 'pharmacy_permissions';

/** Require ANY of the given staff permissions on the active pharmacy. No args = any member. */
export const PharmacyPermission = (...permissions: staff_permission[]) =>
  SetMetadata(PHARMACY_PERMISSIONS_KEY, permissions);

export interface PharmacyContext {
  clinicId: string;
  userId: string;
  isOwner: boolean;
  /** Effective staff permissions (all permissions for owners). */
  permissions: Set<staff_permission>;
  /**
   * Active branch (branch scoping): the staff member's branch, else the
   * `branch-id` header (validated), else the only branch of the pharmacy.
   * Null only for a multi-branch owner viewing "all branches".
   */
  branchId: string | null;
  /** Number of active branches of the pharmacy (UI: transfers, "all branches"). */
  branchCount: number;
  role: string | null;
}

export const PharmacyCtx = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): PharmacyContext =>
    ctx.switchToHttp().getRequest().pharmacy,
);

const PHARMACY_FACILITY_TYPES: string[] = [
  FacilityType.PHARMACY,
  FacilityType.HOSPITAL,
];

@Injectable()
export class PharmacyAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: PatientAccessService,
    private readonly staffRepository: ClinicStaffRepository,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user?.sub) throw new UnauthorizedException();

    const headerId = req.headers?.['clinic-id'] as string | undefined;
    const fromJwt =
      user.activeFacilityId &&
      PHARMACY_FACILITY_TYPES.includes(user.activeFacilityType)
        ? (user.activeFacilityId as string)
        : undefined;
    const requestedId = fromJwt ?? headerId;
    if (!requestedId) {
      throw new ForbiddenException('No active pharmacy selected');
    }

    const clinicId = await this.access.resolveToClinicId(requestedId);
    const rows: Array<{ facility_type: string }> = await this.dataSource.query(
      `SELECT facility_type FROM clinic WHERE id = $1 LIMIT 1`,
      [clinicId],
    );
    if (!rows.length || !PHARMACY_FACILITY_TYPES.includes(rows[0].facility_type)) {
      throw new ForbiddenException('The selected facility is not a pharmacy');
    }

    const required =
      this.reflector.getAllAndOverride<staff_permission[]>(
        PHARMACY_PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? [];

    const isOwner = await this.access.canManageClinic(user, clinicId);
    let permissions: Set<staff_permission>;
    let branchId: string | null = null;
    let role: string | null = null;

    if (isOwner) {
      permissions = new Set(Object.values(staff_permission));
    } else {
      const staff = await this.staffRepository.findByClinicAndUser(clinicId, user.sub);
      if (!staff || (staff as any).status !== 'ACTIVE') {
        throw new ForbiddenException('You are not a member of this pharmacy');
      }
      permissions = new Set(getEffectiveStaffPermissions(staff as any));
      branchId = (staff as any).branchId ?? null;
      role = (staff as any).role ?? null;
      if (required.length && !required.some((p) => permissions.has(p))) {
        throw new ForbiddenException(
          `Missing pharmacy permission: ${required.join(' or ')}`,
        );
      }
    }

    // ── Active branch ──
    const branches: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM clinic_branch WHERE clinic_id = $1 AND "isActive" = true ORDER BY "isMainBranch" DESC, "createdAt" ASC`,
      [clinicId],
    );
    const branchIds = new Set(branches.map((b) => b.id));
    const headerBranch = String(req.headers?.['branch-id'] ?? '').trim();
    if (branchId && !branchIds.has(branchId)) branchId = null; // staff branch closed / moved
    if (!branchId && headerBranch && branchIds.has(headerBranch)) branchId = headerBranch;
    if (!branchId && branches.length === 1) branchId = branches[0]!.id;

    req.pharmacy = {
      clinicId,
      userId: user.sub,
      isOwner,
      permissions,
      branchId,
      branchCount: branches.length,
      role,
    } satisfies PharmacyContext;
    return true;
  }
}

/**
 * Operations that move stock or money need a branch. A multi-branch owner
 * viewing "all branches" must pick one first.
 */
export function requireBranch(ctx: PharmacyContext): string | null {
  if (!ctx.branchId && ctx.branchCount > 1) {
    throw new BadRequestException({ code: 'BRANCH_REQUIRED', message: 'Choose a branch first' });
  }
  return ctx.branchId;
}
