import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { AdminAuditService } from './admin-audit.service';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Records every change made through the admin API (who, what, on which
 * record, with what body, and the result). Reads are not logged here; the
 * sensitive ones (a person's 360 view) are logged explicitly.
 */
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AdminAuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    if (!MUTATING.has(req.method)) return next.handle();

    const routePath: string = req.route?.path || req.path || '';
    const params = req.params || {};
    const targetId = params.id || params.userId || params.clinicId || null;
    const targetType = routePath.split('/').filter(Boolean)[1] || null; // /admin/<type>/...
    const base = {
      actorId: req.user?.sub ?? null,
      actorRole: req.user?.role ?? null,
      action: `${req.method} ${routePath}`,
      targetType,
      targetId,
      ip:
        (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
        req.ip ||
        null,
      details: { params, body: req.body },
    };

    return next.handle().pipe(
      tap({
        next: () =>
          void this.audit.record({
            ...base,
            statusCode: context.switchToHttp().getResponse()?.statusCode ?? 200,
          }),
        error: (err) =>
          void this.audit.record({ ...base, statusCode: err?.status ?? 500 }),
      }),
    );
  }
}
