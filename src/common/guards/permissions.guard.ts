import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { staff_permission, role_type } from '../enum/all.enum';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { Request } from 'express';
import { getEffectiveStaffPermissions, holdsPermission } from '../permissions/staff-permission-catalog';
import { DataSource } from 'typeorm';
import { findOwnerRoles } from '../ownership/owner-roles';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private staffRepository: ClinicStaffRepository,
    private dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<
      staff_permission[]
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);
    if (!requiredPermissions) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const user: any = request.user; // populated by AuthGuard

    if (!user || !user.sub) {
      return false;
    }

    // Bypass for super admins, clinic owners, and clinic admins (assuming they have full rights implicitly)
    if (
      user.role === role_type.SUPER_ADMIN ||
      user.role === role_type.CLINIC_OWNER ||
      user.role === role_type.PHARMACY_OWNER ||
      user.role === role_type.LAB_OWNER ||
      user.role === role_type.RADIOLOGY_OWNER ||
      user.role === role_type.HOSPITAL_OWNER ||
      user.role === role_type.CLINIC_ADMIN
    ) {
      return true;
    }

    // Extract clinicId from request (either from body, params, or query)
    const clinicId =
      request.body?.clinicId ||
      request.params?.clinicId ||
      request.query?.clinicId;

    // Owner of the facility (or of any facility when the route names none), whatever
    // user.role says — accounts approved as owner may still carry PATIENT/DOCTOR.
    const owned = await findOwnerRoles(this.dataSource, user.sub, clinicId || null);
    if (owned.size > 0) {
      return true;
    }

    let staffRecords = [];

    if (clinicId) {
      // If endpoint provides a clinicId, check strictly for that clinic
      const record = await this.staffRepository.findByClinicAndUser(
        clinicId,
        user.sub,
      );
      if (record) staffRecords.push(record);
    } else {
      // If no clinicId is provided in the request payload/params, fetch all staff profiles for this user.
      // (This relies on the Service layer to do strict validation later, but allows them through the guard)
      staffRecords = await this.staffRepository.findByUser(user.sub);
    }

    if (!staffRecords || staffRecords.length === 0) {
      throw new ForbiddenException(
        'You do not have a staff profile for this action.',
      );
    }

    // Check if ANY of the user's staff records have the required permissions
    // Merges custom role permissions + direct permissions into a single set
    const hasPermission = staffRecords.some((staff) => {
      const allPerms = new Set<string>(getEffectiveStaffPermissions(staff));
      return requiredPermissions.some((perm) => holdsPermission(allPerms, perm));
    });

    if (!hasPermission) {
      throw new ForbiddenException(
        'You lack the required granular permissions for this action.',
      );
    }

    return true;
  }
}
