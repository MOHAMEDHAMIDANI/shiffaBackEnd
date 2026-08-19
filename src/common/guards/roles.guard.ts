import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from 'src/common/decorators/roles.decorator';
import { role_type } from '../enum/all.enum';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';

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
