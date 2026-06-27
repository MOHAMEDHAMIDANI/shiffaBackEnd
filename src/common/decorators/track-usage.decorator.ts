import {
  Injectable,
  CallHandler,
  ExecutionContext,
  NestInterceptor,
  applyDecorators,
  UseInterceptors,
  SetMetadata,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AnalyticsService } from 'src/analytics/analytics.service';
import { Reflector } from '@nestjs/core';

export const TRACK_USAGE_KEY = 'trackUsage';

/**
 * Decorator to track usage of an endpoint via PostHog/Mixpanel
 * @param eventName The name of the event to track
 */
export const TrackUsage = (eventName: string) =>
  SetMetadata(TRACK_USAGE_KEY, eventName);

@Injectable()
export class TrackUsageInterceptor implements NestInterceptor {
  constructor(
    private readonly analyticsService: AnalyticsService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const eventName = this.reflector.get<string>(
      TRACK_USAGE_KEY,
      context.getHandler(),
    );

    if (!eventName) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest();
    const userId = request.user?.id || request.user?.sub || 'anonymous';
    const clinicId = request.user?.clinicId;
    const role = request.user?.role;

    return next.handle().pipe(
      tap(() => {
        // Fire and forget
        this.analyticsService.trackEvent(userId, eventName, {
          clinicId,
          role,
          path: request.url,
          method: request.method,
        });
      }),
    );
  }
}
