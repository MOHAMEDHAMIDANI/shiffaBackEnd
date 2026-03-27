import { Injectable, ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Per-user rate limiting guard.
 * Uses authenticated user ID for tracking, falls back to IP for anonymous requests.
 * This prevents a single user from exhausting the rate limit for all users on the same IP.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    // If user is authenticated, throttle by user ID
    if (req.user?.sub) {
      return `user-${req.user.sub}`;
    }
    // Otherwise fall back to IP address
    return req.ips?.length ? req.ips[0] : req.ip;
  }

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    // Skip throttling for WebSocket connections (handled separately)
    const type = context.getType();
    if (type === 'ws') return true;
    return false;
  }
}
