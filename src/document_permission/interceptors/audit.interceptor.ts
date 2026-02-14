import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { AccessControlService } from '../access_control.service';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly accessControlService: AccessControlService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const { user, params, ip, headers, method, query, body } = request;
    const documentId = params.documentId || params.id;
    const userId =
      user?.id ||
      query?.userId ||
      query?.verifiedById ||
      body?.userId ||
      body?.grantedById ||
      body?.requestedBy;

    const startTime = Date.now();
    const action = this.getActionFromMethod(method);

    return next.handle().pipe(
      tap(async () => {
        const duration = Math.floor((Date.now() - startTime) / 1000);
        await this.accessControlService.logAccess({
          documentId,
          accessedBy: userId,
          permissionId: request.permission?.id,
          accessType: action,
          wasAuthorized: true,
          durationSeconds: duration,
          context: {
            ipAddress: ip,
            userAgent: headers['user-agent'],
            deviceId: headers['x-device-id'],
            sessionId: request.session?.id,
            mfaVerified: request.session?.mfaVerified,
          },
        });
      }),
      catchError(async (error) => {
        await this.accessControlService.logAccess({
          documentId,
          accessedBy: userId,
          accessType: action,
          wasAuthorized: false,
          denialReason: error.message,
          context: { ipAddress: ip },
        });
        throw error;
      }),
    );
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
