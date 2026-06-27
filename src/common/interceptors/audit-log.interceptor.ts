import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('AuditLog');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const { method, url, body, user } = request;

    // We only want to log mutating requests
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const userId = user?.id || user?.sub || 'anonymous';
      const clinicId = user?.clinicId || 'none';
      const role = user?.role || 'unknown';

      // Log before execution
      this.logger.log(
        `[AUDIT] User: ${userId} (${role}) | Clinic: ${clinicId} | Action: ${method} ${url} | Payload: ${JSON.stringify(
          this.sanitizePayload(body),
        )}`,
      );
    }

    return next.handle().pipe(
      tap({
        next: (val: unknown) => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
            this.logger.log(
              `[AUDIT] Action: ${method} ${url} | Status: SUCCESS`,
            );
          }
        },
        error: (err: Error) => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
            this.logger.error(
              `[AUDIT] Action: ${method} ${url} | Status: FAILED | Error: ${err.message}`,
            );
          }
        },
      }),
    );
  }

  /** Removes sensitive fields like passwords from the audit log */
  private sanitizePayload(body: any): any {
    if (!body || typeof body !== 'object') return body;
    const sanitized = { ...body };
    const sensitiveKeys = ['password', 'token', 'secret', 'creditCard'];
    for (const key of sensitiveKeys) {
      if (key in sanitized) sanitized[key] = '[REDACTED]';
    }
    return sanitized;
  }
}
