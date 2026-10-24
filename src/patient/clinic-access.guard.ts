import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PatientAccessService } from './patient-access.service';

export const CLINIC_ACCESS_KEY = 'clinicAccess';

export type ClinicAccessScope = 'access' | 'manage';

export type ParamSource = 'param' | 'query' | 'body';

export interface ClinicAccessOptions {
  paramName?: string;
  source?: ParamSource;
}

export interface ClinicAccessMeta {
  scope: ClinicAccessScope;
  paramName: string;
  source: ParamSource;
}

export function ClinicAccess(
  scope: ClinicAccessScope,
  paramOrOptions?: string | ClinicAccessOptions,
) {
  let paramName = 'clinicId';
  let source: ParamSource = 'param';

  if (typeof paramOrOptions === 'string') {
    paramName = paramOrOptions;
  } else if (paramOrOptions && typeof paramOrOptions === 'object') {
    if (paramOrOptions.paramName) paramName = paramOrOptions.paramName;
    if (paramOrOptions.source) source = paramOrOptions.source;
  }

  return SetMetadata(CLINIC_ACCESS_KEY, {
    scope,
    paramName,
    source,
  } as ClinicAccessMeta);
}

/**
 * Guard that enforces clinic-level access for routes like
 *   GET /patient/clinic/:clinicId
 *   GET /patient/clinic/:clinicId/search
 *
 * scope='access'  → any affiliated staff/doctor may enter
 * scope='manage'  → only clinic owners/admins or platform admins
 */
@Injectable()
export class ClinicAccessGuard implements CanActivate {
  private readonly logger = new Logger(ClinicAccessGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly accessService: PatientAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<ClinicAccessMeta>(
      CLINIC_ACCESS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!meta) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user?.sub) throw new ForbiddenException('Authentication required');

    const paramName = meta.paramName;
    let clinicId: string | undefined;

    if (meta.source === 'body') {
      clinicId = req.body?.[paramName];
    } else if (meta.source === 'query') {
      clinicId = req.query?.[paramName];
    } else {
      clinicId = req.params?.[paramName];
    }

    if (!clinicId) {
      this.logger.warn(`ClinicAccessGuard: no clinicId found in ${meta.source} property "${paramName}"`);
      throw new ForbiddenException('You do not have permission to access this resource');
    }

    let allowed: boolean;
    try {
      if (meta.scope === 'manage') {
        allowed = await this.accessService.canManageClinic(user, clinicId);
      } else {
        allowed = await this.accessService.canAccessClinic(user, clinicId);
      }
    } catch (e: any) {
      this.logger.error(`ClinicAccessGuard check failed: ${e.message}`, e.stack);
      allowed = false;
    }

    if (!allowed) {
      throw new ForbiddenException(
        'You do not have permission to access this clinic\'s patients',
      );
    }
    return true;
  }
}
