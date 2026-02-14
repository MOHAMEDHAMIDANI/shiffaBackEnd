import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessControlService } from '../access_control.service';
import { SecurityMonitoringService } from '../security_monitoring.service';

export const Action = (action: string) => SetMetadata('action', action);

@Injectable()
export class DocumentAccessGuard implements CanActivate {
  constructor(
    private readonly accessControlService: AccessControlService,
    private readonly securityMonitoringService: SecurityMonitoringService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const requiredAction =
      this.reflector.get<string>('action', context.getHandler()) ||
      this.getActionFromMethod(request.method);

    const { user, params, ip, headers, query, body } = request;
    const documentId = params.documentId || params.id;
    const userId =
      user?.id ||
      query?.userId ||
      query?.verifiedById ||
      body?.userId ||
      body?.grantedById ||
      body?.requestedBy;

    const accessDecision = await this.accessControlService.verifyAccess({
      userId,
      documentId,
      action: requiredAction as any,
      context: {
        ipAddress: ip,
        userAgent: headers['user-agent'],
        deviceId: headers['x-device-id'],
        sessionId: request.session?.id,
        mfaVerified: request.session?.mfaVerified,
      },
    });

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

    const suspiciousEvents = await this.securityMonitoringService.detectSuspiciousActivity({
      documentId,
      accessedBy: userId,
      ipAddress: ip,
      location: request.headers['x-location'],
    });

    if (suspiciousEvents.some((event) => event.severity === 'CRITICAL')) {
      throw new UnauthorizedException('Access blocked due to security concerns');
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
