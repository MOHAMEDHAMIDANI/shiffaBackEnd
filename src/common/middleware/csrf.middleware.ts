import {
  Injectable,
  NestMiddleware,
  Controller,
  Get,
  Req,
  Res,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response, NextFunction } from 'express';
import { doubleCsrf, type DoubleCsrfConfigOptions } from 'csrf-csrf';
import { Public } from 'src/common/decorators/public.decorator';

/** Shared factory so middleware + controller use the same config */
function createCsrfConfig(
  configService: ConfigService,
): DoubleCsrfConfigOptions {
  const isProduction = configService.get<string>('NODE_ENV') === 'production';
  return {
    getSecret: () =>
      configService.get<string>('ACCESS_TOKEN_SECRET', 'csrf-secret-fallback'),
    getSessionIdentifier: (req) =>
      (req as any).cookies?.['access_token'] ?? (req as any).ip ?? '',
    cookieName: '__csrf',
    cookieOptions: {
      httpOnly: true,
      sameSite: isProduction ? 'strict' : 'lax',
      secure: isProduction,
      path: '/',
    },
    getCsrfTokenFromRequest: (req) =>
      (req as Request).headers['x-csrf-token'] as string,
  };
}

/** Authorization: Bearer … and no access_token / refresh_token cookie. */
export function isBearerOnlyRequest(req: Request): boolean {
  const auth = req.headers?.authorization ?? '';
  if (!/^Bearer\s+\S+/i.test(auth)) return false;
  const cookies = (req as any).cookies ?? {};
  return !cookies['access_token'] && !cookies['refresh_token'];
}

@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  private csrfProtection: ReturnType<typeof doubleCsrf>;

  constructor(private readonly configService: ConfigService) {
    this.csrfProtection = doubleCsrf(createCsrfConfig(configService));
  }

  use(req: Request, res: Response, next: NextFunction) {
    // Skip CSRF for GET/HEAD/OPTIONS (safe methods)
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return next();
    }

    // Skip CSRF for Socket.IO polling transport
    if (req.path.startsWith('/socket.io')) {
      return next();
    }

    // Bearer-only requests (the mobile app): CSRF attacks ride on cookies the browser attaches
    // by itself; a request that authenticates with an explicit Authorization header and carries
    // no session cookie cannot be forged that way.
    if (isBearerOnlyRequest(req)) {
      return next();
    }

    // Skip CSRF for root path (likely Nuxt internal requests or misconfigured)
    if (req.path === '/' || req.path === '') {
      return next();
    }

    // Skip CSRF for auth endpoints:
    // - Pre-auth endpoints that don't have cookies yet (login, signup, OTP)
    // - Token management endpoints that are already protected by httpOnly cookies + AuthGuard
    // - Profile endpoints that use GET (but included for safety)
    const skipPaths = [
      '/auth/login',
      '/auth/signup',
      '/auth/verifyOtp',
      '/auth/regenerateOtp',
      '/auth/restore-account',
      '/auth/verify-restore-otp',
      '/auth/find-email',
      '/auth/find-phone',
      '/auth/recover-email/request-otp',
      '/auth/recover-email/confirm',
      '/auth/recover-phone/request-otp',
      '/auth/recover-phone/confirm',
      '/auth/reset-password/request-otp',
      '/auth/reset-password/confirm',
      '/auth/verifyToken',
      '/auth/refreshToken',
      '/auth/logout',
      '/auth/myProfile',
      '/auth/getUserFromToken',
      '/auth/csrf-token',
    ];
    const normalizedPath = req.path.replace(/\/+$/, ''); // strip trailing slashes
    if (skipPaths.some((p) => normalizedPath === p)) {
      return next();
    }
    // Anonymous result deposit for paper orders: no cookie session is used
    // (an SMS code proves the depositing facility), so CSRF does not apply.
    if (normalizedPath.startsWith('/public/result-deposit/')) {
      return next();
    }
    // Analyzer results from the Shiffa gateway: authenticated by the analyzer key or the
    // gateway secret (x-agent-secret), no cookies.
    if (normalizedPath === '/lab-instrument/results' || /^\/lab-instrument\/gateway\/[0-9a-f-]{36}\/results$/i.test(normalizedPath)) {
      return next();
    }

    // Use validateRequest directly so we throw a proper NestJS exception
    // instead of passing a raw http-errors ForbiddenError via next(err)
    if (!this.csrfProtection.validateRequest(req)) {
      throw new ForbiddenException('Invalid CSRF token');
    }
    next();
  }
}

/**
 * Controller to issue CSRF tokens to the frontend.
 * Frontend should call GET /auth/csrf-token and then include
 * the returned token in `x-csrf-token` header for all state-changing requests.
 */
@Controller('auth')
export class CsrfController {
  private generateCsrfToken: ReturnType<typeof doubleCsrf>['generateCsrfToken'];

  constructor(private readonly configService: ConfigService) {
    const { generateCsrfToken } = doubleCsrf(createCsrfConfig(configService));
    this.generateCsrfToken = generateCsrfToken;
  }

  @Get('csrf-token')
  @Public()
  getCsrfToken(@Req() req: Request, @Res() res: Response) {
    const token = this.generateCsrfToken(req, res);
    (res as any).json({ csrfToken: token });
  }
}
