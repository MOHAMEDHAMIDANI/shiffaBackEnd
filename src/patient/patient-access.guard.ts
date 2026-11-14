import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PatientAccessService, AccessScope } from './patient-access.service';

export const PATIENT_ACCESS_KEY = 'patientAccess';

export type ParamSource = 'param' | 'query' | 'body';

export interface PatientAccessOptions {
  paramName?: string;
  source?: ParamSource;
  via?: 'record' | 'document' | 'visit' | 'note' | 'user';
}

export interface PatientAccessMeta {
  scope: AccessScope;
  paramName: string;
  source: ParamSource;
  via?: 'record' | 'document' | 'visit' | 'note' | 'user';
}

/**
 * Decorator overloads:
 *   @PatientAccess('read')
 *   @PatientAccess('contribute', { source: 'body', paramName: 'patientId' })
 *   @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'record' })
 *   @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
 *
 * Backwards-compatible legacy signature:
 *   @PatientAccess('clinical', 'id', 'record')
 */
export function PatientAccess(
  scope: AccessScope,
  paramOrOptions?: string | PatientAccessOptions,
  legacyVia?: 'record' | 'document' | 'visit' | 'note' | 'user',
) {
  let paramName = 'id';
  let source: ParamSource = 'param';
  let via: 'record' | 'document' | 'visit' | 'note' | 'user' | undefined = legacyVia;

  if (typeof paramOrOptions === 'string') {
    paramName = paramOrOptions;
    // Default source based on parameter name heuristic for legacy callers
    if (paramName === 'patientId' || paramName === 'clinicId') {
      // In legacy code, patientId might be in body or param; caller should specify options
    }
  } else if (paramOrOptions && typeof paramOrOptions === 'object') {
    if (paramOrOptions.paramName) paramName = paramOrOptions.paramName;
    if (paramOrOptions.source) source = paramOrOptions.source;
    if (paramOrOptions.via) via = paramOrOptions.via;
  }

  return SetMetadata(PATIENT_ACCESS_KEY, {
    scope,
    paramName,
    source,
    via,
  } as PatientAccessMeta);
}

/**
 * Guard that enforces patient-level access control.
 * Strictly respects the declared `source` ('param' | 'query' | 'body') to prevent parameter shadowing.
 * Unifies all resolution failures into a generic ForbiddenException to prevent resource enumeration.
 */
@Injectable()
export class PatientAccessGuard implements CanActivate {
  private readonly logger = new Logger(PatientAccessGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly accessService: PatientAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<PatientAccessMeta>(
      PATIENT_ACCESS_KEY,
      [context.getHandler(), context.getClass()],
    );

    // If the decorator isn't present, let the request through
    if (!meta) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user;

    if (!user?.sub) {
      throw new ForbiddenException('Authentication required');
    }

    const paramName = meta.paramName;
    let resourceId: string | undefined;

    // Single source of truth: strictly extract from declared source to prevent shadowing
    if (meta.source === 'body') {
      resourceId = req.body?.[paramName];
    } else if (meta.source === 'query') {
      resourceId = req.query?.[paramName];
    } else {
      // Default to route params
      resourceId = req.params?.[paramName];
    }

    if (!resourceId) {
      this.logger.warn(`PatientAccessGuard: no id found in ${meta.source} property "${paramName}"`);
      throw new ForbiddenException('You do not have permission to access this resource');
    }

    // Self-access rule for user ID
    if (meta.via === 'user') {
      if (resourceId === user.sub) {
        // Patient accessing their own user-scoped resource
        return true;
      }
    }

    // Resolve patientId if needed
    let patientId: string;
    try {
      if (meta.via === 'record') {
        const resolved = await this.accessService.resolvePatientFromRecord(resourceId);
        if (!resolved) throw new ForbiddenException('You do not have permission to access this resource');
        patientId = resolved;
      } else if (meta.via === 'document') {
        const resolved = await this.accessService.resolvePatientFromDocument(resourceId);
        if (!resolved) throw new ForbiddenException('You do not have permission to access this resource');
        patientId = resolved;
      } else if (meta.via === 'visit') {
        const resolved = await this.accessService.resolvePatientFromVisit(resourceId);
        if (!resolved) throw new ForbiddenException('You do not have permission to access this resource');
        patientId = resolved;
      } else if (meta.via === 'note') {
        const resolved = await this.accessService.resolvePatientFromNote(resourceId);
        if (!resolved) throw new ForbiddenException('You do not have permission to access this resource');
        patientId = resolved;
      } else if (meta.via === 'user') {
        const resolved = await this.accessService.resolvePatientFromUser(resourceId);
        if (!resolved) throw new ForbiddenException('You do not have permission to access this resource');
        patientId = resolved;
      } else {
        patientId = resourceId;
      }
    } catch (e: any) {
      if (e instanceof ForbiddenException) throw e;
      this.logger.error(`PatientAccessGuard resolution error: ${e.message}`, e.stack);
      throw new ForbiddenException('You do not have permission to access this resource');
    }

    let allowed: boolean;
    try {
      switch (meta.scope) {
        case 'read':
          allowed = await this.accessService.canReadPatient(user, patientId);
          break;
        case 'contribute':
          allowed = await this.accessService.canContributePatient(user, patientId);
          break;
        case 'clinical':
        case 'write':
          allowed = await this.accessService.canClinicalPatient(user, patientId);
          break;
        case 'manage':
          allowed = await this.accessService.canManagePatient(user, patientId);
          break;
        default:
          allowed = false;
      }
    } catch (e: any) {
      this.logger.error(`PatientAccessGuard check failed: ${e.message}`, e.stack);
      allowed = false;
    }

    if (!allowed) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    return true;
  }
}
