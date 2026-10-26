import { Injectable, Logger } from '@nestjs/common';
import { Inject } from '@nestjs/common';
// import Redis from 'ioredis'; // COMMENTED OUT
// import { REDIS_CLIENTS } from 'src/redis/redis.module'; // COMMENTED OUT
import { MemoryCacheService } from 'src/cache/memory-cache.service';

export enum SecurityEventType {
  LOGIN_ATTEMPT = 'LOGIN_ATTEMPT',
  LOGIN_SUCCESS = 'LOGIN_SUCCESS',
  LOGIN_FAILED = 'LOGIN_FAILED',
  LOGOUT = 'LOGOUT',
  TOKEN_REFRESH = 'TOKEN_REFRESH',
  TOKEN_BLACKLISTED = 'TOKEN_BLACKLISTED',
  OTP_SENT = 'OTP_SENT',
  OTP_VERIFIED = 'OTP_VERIFIED',
  OTP_FAILED = 'OTP_FAILED',
  ACCOUNT_LOCKED = 'ACCOUNT_LOCKED',
  ACCOUNT_UNLOCKED = 'ACCOUNT_UNLOCKED',
  ROLE_CHANGED = 'ROLE_CHANGED',
  PASSWORD_RESET = 'PASSWORD_RESET',
  // Password login events (added for password auth feature)
  PASSWORD_LOGIN_SUCCESS = 'PASSWORD_LOGIN_SUCCESS',
  PASSWORD_LOGIN_FAILED = 'PASSWORD_LOGIN_FAILED',
  ACCOUNT_LOCKED_PASSWORD = 'ACCOUNT_LOCKED_PASSWORD',
  PASSWORD_SET = 'PASSWORD_SET',
  PASSWORD_CHANGED = 'PASSWORD_CHANGED',
}

export interface SecurityAuditLog {
  eventType: SecurityEventType;
  userId?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, any>;
  timestamp: Date;
}

@Injectable()
export class SecurityAuditService {
  private readonly logger = new Logger(SecurityAuditService.name);

  constructor(private readonly redisCache: MemoryCacheService) {}

  /**
   * Log a security event for audit purposes
   */
  async logEvent(log: SecurityAuditLog): Promise<void> {
    try {
      const logKey = `security:audit:${log.userId || 'anonymous'}:${Date.now()}`;
      const logData = {
        ...log,
        timestamp: log.timestamp.toISOString(),
      };

      // Store in Redis with 90 days retention
      await this.redisCache.set(
        logKey,
        JSON.stringify(logData),
        'EX',
        90 * 24 * 60 * 60, // 90 days
      );

      // Also log to console for immediate visibility
      this.logger.log(
        `[SECURITY AUDIT] ${log.eventType} - User: ${log.userId || 'anonymous'} - IP: ${log.ipAddress || 'unknown'}`,
      );
    } catch (error) {
      this.logger.error(`Failed to log security event: ${error.message}`);
    }
  }

  /**
   * Get security audit logs for a user
   */
  async getUserAuditLogs(
    userId: string,
    limit: number = 100,
  ): Promise<SecurityAuditLog[]> {
    try {
      const pattern = `security:audit:${userId}:*`;
      const keys = await this.redisCache.keys(pattern);

      if (keys.length === 0) return [];

      // Get the most recent logs
      const sortedKeys = keys.sort().reverse().slice(0, limit);
      const logs = await Promise.all(
        sortedKeys.map(async (key) => {
          const data = await this.redisCache.get(key);
          if (data) {
            const log = JSON.parse(data);
            return {
              ...log,
              timestamp: new Date(log.timestamp),
            };
          }
          return null;
        }),
      );

      return logs.filter((log) => log !== null) as SecurityAuditLog[];
    } catch (error) {
      this.logger.error(`Failed to retrieve audit logs: ${error.message}`);
      return [];
    }
  }
}
