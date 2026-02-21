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

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private staffRepository: ClinicStaffRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<staff_permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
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
      user.role === role_type.CLINIC_ADMIN
    ) {
      return true;
    }

    // Extract clinicId from request (either from body, params, or query)
    const clinicId =
      request.body?.clinicId ||
      request.params?.clinicId ||
      request.query?.clinicId;

    let staffRecords = [];

    if (clinicId) {
      // If endpoint provides a clinicId, check strictly for that clinic
      const record = await this.staffRepository.findByClinicAndUser(clinicId, user.sub);
      if (record) staffRecords.push(record);
    } else {
      // If no clinicId is provided in the request payload/params, fetch all staff profiles for this user.
      // (This relies on the Service layer to do strict validation later, but allows them through the guard)
      staffRecords = await this.staffRepository.findByUser(user.sub);
    }

    if (!staffRecords || staffRecords.length === 0) {
      throw new ForbiddenException('You do not have a staff profile for this action.');
    }

    // Check if ANY of the user's staff records have the required permissions
    const hasPermission = staffRecords.some((staff) => {
      // If they have a custom role template, check the template's permissions
      if (staff.customRole && staff.customRole.permissions) {
        return requiredPermissions.some((perm) => staff.customRole.permissions.includes(perm));
      }
      // Otherwise check their direct, standard permissions array
      if (staff.permissions) {
        return requiredPermissions.some((perm) => staff.permissions.includes(perm));
      }
      return false;
    });

    if (!hasPermission) {
      throw new ForbiddenException('You lack the required granular permissions for this action.');
    }

    return true;
  }
}
