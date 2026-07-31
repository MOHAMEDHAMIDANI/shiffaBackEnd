import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Observable } from 'rxjs';
import { role_type } from 'src/common/enum/all.enum';
import { IS_PUBLIC_KEY } from 'src/common/decorators/public.decorator';

declare global {
  namespace Express {
    export interface Request {
      user?: {
        sub: string;
        phoneNumber: string;
        role: role_type;
        activeRole?: string;
        activeFacilityId?: string;
        activeFacilityType?: string;
      };
    }
  }
}
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private configService: ConfigService,
    private jwtService: JwtService,
    private reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('Token not found');
    }

    try {
      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      });

      request.user = {
        ...payload,
        activeRole: payload.activeRole,
        activeFacilityId: payload.activeFacilityId,
        activeFacilityType: payload.activeFacilityType,
      };
    } catch (err) {
      throw new UnauthorizedException('Invalid token');
    }

    return true;
  }

  private extractTokenFromHeader(request: any): string | null {
    // 1. Try Authorization header
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type === 'Bearer' && token) return token;

    // 2. Fallback to query string (for SSE/EventSource)
    if (request.query?.token) {
      return request.query.token;
    }

    // 3. Fallback to httpOnly cookie
    if (request.cookies?.access_token) {
      return request.cookies.access_token;
    }

    return null;
  }
}
