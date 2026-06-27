import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessControlService } from '../access_control.service';
import { SecurityMonitoringService } from '../security_monitoring.service';

export const Action = (action: string) => SetMetadata('action', action);

/** Roles allowed to act on behalf of another user (delegated access) */
const DELEGATED_ACCESS_ROLES = [
  'CLINIC_OWNER',
  'CLINIC_ADMIN',
  'ADMIN',
  'SUPER_ADMIN',
];

@Injectable()
export class DocumentAccessGuard implements CanActivate {
  constructor(
    private readonly accessControlService: AccessControlService,
    private readonly securityMonitoringService: SecurityMonitoringService,
    private readonly reflector: Reflector,
  ) {}
  private readonly logger = new Logger(DocumentAccessGuard.name);
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const requiredAction =
      this.reflector.get<string>('action', context.getHandler()) ||
      this.getActionFromMethod(request.method);

    const { user, params, ip, headers, query } = request;
    const documentId = params.documentId || params.id;
    // SECURITY: Always use the authenticated user from JWT
    // Never trust userId from query/body params to prevent IDOR
    const userId = user?.sub || user?.id;

    if (!userId) {
      this.logger.warn('DocumentAccessGuard: No authenticated user found');
      throw new ForbiddenException(
        'Authentication required for document access',
      );
    }

    const accessContext = {
      ipAddress: ip,
      userAgent: headers['user-agent'],
      deviceId: headers['x-device-id'],
      sessionId: request.session?.id,
      mfaVerified: request.session?.mfaVerified,
    };

    let accessDecision = await this.accessControlService.verifyAccess({
      userId,
      documentId,
      action: requiredAction as any,
      context: accessContext,
    });

    // ── Delegated access fallback ──────────────────────────────────────
    // If the JWT user is a clinic owner/admin, they may be acting on behalf
    // of a doctor whose permission was granted.  Re-check with that userId.
    if (
      !accessDecision.allowed &&
      user?.role &&
      DELEGATED_ACCESS_ROLES.includes(user.role) &&
      query?.userId &&
      query.userId !== userId
    ) {
      this.logger.log(
        `Delegated access: ${user.role} ${userId} acting as ${query.userId} for document ${documentId}`,
      );
      accessDecision = await this.accessControlService.verifyAccess({
        userId: query.userId,
        documentId,
        action: requiredAction as any,
        context: accessContext,
      });
    }
    // ── End delegated access fallback ──────────────────────────────────

    if (!accessDecision.allowed) {
      await this.accessControlService.logAccess({
        documentId,
        accessedBy: userId,
        accessType: requiredAction,
        wasAuthorized: false,
        denialReason: accessDecision.reason,
        context: { ipAddress: ip },
      });

      throw new ForbiddenException(accessDecision.reason);
    }

    const suspiciousEvents =
      await this.securityMonitoringService.detectSuspiciousActivity({
        documentId,
        accessedBy: userId,
        ipAddress: ip,
        location: request.headers['x-location'],
      });

    if (suspiciousEvents.some((event) => event.severity === 'CRITICAL')) {
      throw new UnauthorizedException(
        'Access blocked due to security concerns',
      );
    }

    request.permission = accessDecision.permission;
    request.restrictions = accessDecision.restrictions;

    return true;
  }

  private getActionFromMethod(method: string): string {
    const mapping = {
      GET: 'VIEW',
      POST: 'EDIT',
      PUT: 'EDIT',
      PATCH: 'EDIT',
      DELETE: 'DELETE',
    } as Record<string, string>;

    return mapping[method] || 'VIEW';
  }
}
