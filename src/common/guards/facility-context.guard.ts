import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Ensures the user has an active facility context (activeFacilityId) in their session.
 * Used on endpoints that require the user to be operating within a specific facility.
 */
@Injectable()
export class FacilityContextGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !user.activeFacilityId) {
      throw new UnauthorizedException(
        'No active facility context. Please select a facility context first.',
      );
    }

    return true;
  }
}
