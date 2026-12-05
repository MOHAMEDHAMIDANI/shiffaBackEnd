import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from 'src/common/decorators/roles.decorator';
import { role_type } from '../enum/all.enum';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { DataSource } from 'typeorm';
import { findActingDoctorId, findOwnerRoles, isOwnerRole } from '../ownership/owner-roles';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly moduleRef: ModuleRef,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<role_type[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !user.role) {
      return false;
    }

    if (user.role === role_type.ADMIN || user.role === role_type.SUPER_ADMIN) {
      return true;
    }

    if (
      requiredRoles.includes(user.role) ||
      (user.activeRole && requiredRoles.includes(user.activeRole))
    ) {
      return true;
    }

    // Owner & doctor of the active clinic: his owner session is also his doctor session.
    // Re-checked in the database (the link may have been removed since the token was issued).
    if (
      requiredRoles.includes(role_type.DOCTOR) &&
      user.actsAsDoctor &&
      user.sub &&
      isOwnerRole(user.activeRole)
    ) {
      try {
        const dataSource = this.moduleRef.get(DataSource, { strict: false });
        if (await findActingDoctorId(dataSource, user.sub, user.activeFacilityId)) return true;
      } catch {
        // fall through
      }
    }

    // Hospital owners work in the clinic portal: CLINIC_OWNER routes are theirs too.
    if (
      requiredRoles.includes(role_type.CLINIC_OWNER) &&
      (user.role === role_type.HOSPITAL_OWNER ||
        user.activeRole === role_type.HOSPITAL_OWNER)
    ) {
      return true;
    }

    // Owner approved on an account that was already a patient/doctor: user.role is
    // still PATIENT/DOCTOR, the ownership tables say otherwise.
    if (user.sub && requiredRoles.some((r) => isOwnerRole(r))) {
      try {
        const dataSource = this.moduleRef.get(DataSource, { strict: false });
        const owned = await findOwnerRoles(dataSource, user.sub);
        if (requiredRoles.some((r) => owned.has(r))) return true;
      } catch {
        // DataSource unavailable — fall through.
      }
    }

    // Staff invited on a generic USER/PATIENT account may still carry that role in JWT.
    try {
      const staffRepository = this.moduleRef.get(ClinicStaffRepository, {
        strict: false,
      });
      if (staffRepository && user.sub) {
        const staffRecords = await staffRepository.findByUser(user.sub);
        if (
          staffRecords.some((staff) =>
            requiredRoles.includes(staff.role as unknown as role_type),
          )
        ) {
          return true;
        }
      }
    } catch {
      // Repository unavailable in this module context — fall through to deny.
    }

    return false;
  }
}
