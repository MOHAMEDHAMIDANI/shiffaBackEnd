import { Injectable, NestMiddleware, Controller, Get, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response, NextFunction } from 'express';
import { doubleCsrf, type DoubleCsrfConfigOptions } from 'csrf-csrf';

/** Shared factory so middleware + controller use the same config */
function createCsrfConfig(configService: ConfigService): DoubleCsrfConfigOptions {
  const isProduction = configService.get<string>('NODE_ENV') === 'production';
  return {
    getSecret: () => configService.get<string>('ACCESS_TOKEN_SECRET', 'csrf-secret-fallback'),
    getSessionIdentifier: (req) => (req as any).cookies?.['access_token'] ?? (req as any).ip ?? '',
    cookieName: '__csrf',
    cookieOptions: {
      httpOnly: true,
      sameSite: isProduction ? 'strict' : 'lax',
      secure: isProduction,
      path: '/',
    },
    getCsrfTokenFromRequest: (req) => (req as Request).headers['x-csrf-token'] as string,
  };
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

    // Skip CSRF for auth endpoints that don't require cookies yet
    const skipPaths = ['/auth/login', '/auth/signup', '/auth/verifyOtp', '/auth/regenerateOtp', '/auth/restore-account'];
    if (skipPaths.some((path) => req.path === path)) {
      return next();
    }

    this.csrfProtection.doubleCsrfProtection(req, res, next);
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
  getCsrfToken(@Req() req: Request, @Res() res: Response) {
    const token = this.generateCsrfToken(req, res);
    (res as any).json({ csrfToken: token });
  }
}
