import { Injectable, ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerRequest } from '@nestjs/throttler';

/** Same as ThrottlerModule.forRoot in app.module (60 requests / minute). */
const DEFAULT_LIMIT = 60;

import * as crypto from 'crypto';

/**
 * Per-user rate limiting guard.
 * Uses authenticated user ID for tracking, falls back to IP for anonymous requests.
 * This prevents a single user from exhausting the rate limit for all users on the same IP.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    // 1. If user is authenticated, throttle by user ID
    if (req.user?.sub) {
      return `user-${req.user.sub}`;
    }

    // 2. If it's a token refresh request with a refresh_token cookie, track by token hash
    // This ensures distinct users behind the same proxy or shared Wi-Fi don't exhaust each other's quota
    const refreshToken = req.cookies?.['refresh_token'];
    if (refreshToken && typeof refreshToken === 'string') {
      const tokenHash = crypto
        .createHash('sha256')
        .update(refreshToken)
        .digest('hex')
        .substring(0, 16);
      return `refresh-${tokenHash}`;
    }

    // 3. Otherwise fall back to the real client IP address
    return `ip-${this.getClientIp(req)}`;
  }

  /**
   * Reading pages (GET) gets 5x the default limit: reloading a screen a few
   * times fires many reads and must not lock the user out. Writes keep the
   * default, and handlers with their own stricter @Throttle keep theirs.
   */
  protected async handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    const { req } = this.getRequestResponse(requestProps.context);
    if (req?.method === 'GET' && requestProps.limit === DEFAULT_LIMIT) {
      return super.handleRequest({ ...requestProps, limit: DEFAULT_LIMIT * 5 });
    }
    return super.handleRequest(requestProps);
  }

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    // Skip throttling for WebSocket connections (handled separately)
    const type = context.getType();
    if (type === 'ws') return true;
    return false;
  }

  /** Loopback / private peer = our own reverse proxy (matches main.ts 'trust proxy'). */
  private isTrustedPeer(addr: string | undefined): boolean {
    if (!addr) return false;
    const a = addr.replace(/^::ffff:/, '');
    return (
      a === '127.0.0.1' || a === '::1' ||
      /^10\./.test(a) || /^192\.168\./.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a) ||
      /^169\.254\./.test(a) || /^f[cd][0-9a-f]{2}:/i.test(a) || /^fe80:/i.test(a)
    );
  }

  private getClientIp(req: Record<string, any>): string {
    // Forwarding headers are only believable when the request reached us
    // through our own proxy; otherwise a client could rotate them to dodge limits.
    if (!this.isTrustedPeer(req.socket?.remoteAddress)) {
      return req.socket?.remoteAddress || req.ip || '0.0.0.0';
    }
    // Cloudflare connecting IP
    if (req.headers?.['cf-connecting-ip']) {
      return (req.headers['cf-connecting-ip'] as string).trim();
    }
    // Nginx X-Real-IP
    if (req.headers?.['x-real-ip']) {
      return (req.headers['x-real-ip'] as string).trim();
    }
    // Standard X-Forwarded-For (client is the leftmost IP)
    const xForwardedFor = req.headers?.['x-forwarded-for'];
    if (xForwardedFor) {
      const firstIp = (
        Array.isArray(xForwardedFor) ? xForwardedFor[0] : xForwardedFor
      )
        .split(',')[0]
        .trim();
      if (firstIp) return firstIp;
    }
    // Express req.ips / req.ip
    if (req.ips && req.ips.length > 0) {
      return req.ips[0];
    }
    return req.ip || req.socket?.remoteAddress || '127.0.0.1';
  }
}
