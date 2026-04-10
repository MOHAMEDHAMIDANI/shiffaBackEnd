/**
 * ============================================================================
 * ORIGINAL REDIS MODULE — COMMENTED OUT FOR COST OPTIMIZATION
 * ============================================================================
 * This module has been replaced by MemoryCacheModule (src/cache/memory-cache.module.ts)
 * to eliminate Redis hosting costs (~$70/mo).
 * 
 * TO RESTORE: Uncomment the providers below and remove MemoryCacheModule from AppModule.
 * ============================================================================
 */

// import Redis from 'ioredis';
import { Module, Global } from '@nestjs/common';
// import { ConfigModule, ConfigService } from '@nestjs/config';

/**
 * These tokens are still exported so that existing code references compile.
 * They now resolve to MemoryCacheService via MemoryCacheModule.
 */
export const REDIS_CLIENTS = {
    CACHE: 'REDIS_CACHE',
    GEO: 'REDIS_GEO',
};

@Global()
@Module({
    imports: [],
    providers: [],
    exports: [],
})
export class RedisModule { }

/* ============================================================================
 * ORIGINAL REDIS MODULE CODE — UNCOMMENT TO RESTORE REDIS
 * ============================================================================
 *
 * import Redis from 'ioredis';
 * import { Module, Global } from '@nestjs/common';
 * import { ConfigModule, ConfigService } from '@nestjs/config';
 *
 * export const REDIS_CLIENTS = {
 *     CACHE: 'REDIS_CACHE',
 *     GEO: 'REDIS_GEO',
 * };
 *
 * @Global()
 * @Module({
 *     imports: [ConfigModule],
 *     providers: [
 *         {
 *             provide: REDIS_CLIENTS.CACHE,
 *             useFactory: (configService: ConfigService) => {
 *                 const redisUrl = configService.get('CACHE_REDIS_URL') || configService.get('REDIS_URL');
 *                 const useTls = configService.get('REDIS_USE_TLS') === 'true' || 
 *                               configService.get('REDIS_CACHE_TLS') === 'true' || 
 *                               (redisUrl && redisUrl.startsWith('rediss://'));
 *
 *                 const redisOptions: any = {
 *                     maxRetriesPerRequest: null,
 *                     enableReadyCheck: false,
 *                     retryStrategy: (times) => {
 *                         if (times > 3) return null;
 *                         return Math.min(times * 200, 1000);
 *                     },
 *                 };
 *
 *                 if (useTls) {
 *                     redisOptions.tls = { rejectUnauthorized: false };
 *                 }
 *
 *                 const redis = redisUrl
 *                     ? new Redis(redisUrl, redisOptions)
 *                     : new Redis({
 *                         host: configService.get('REDIS_CACHE_HOST'),
 *                         port: configService.get('REDIS_CACHE_PORT', 6379),
 *                         password: configService.get('REDIS_CACHE_PASSWORD'),
 *                         ...redisOptions,
 *                     });
 *
 *                 redis.on('error', (err) => {
 *                     console.error('Redis Cache Error:', err);
 *                 });
 *
 *                 return redis;
 *             },
 *             inject: [ConfigService],
 *         },
 *         {
 *             provide: REDIS_CLIENTS.GEO,
 *             useFactory: (configService: ConfigService) => {
 *                 const redisUrl = configService.get('GEO_REDIS_URL') || configService.get('REDIS_URL');
 *                 const useTls = configService.get('REDIS_USE_TLS') === 'true' || 
 *                               configService.get('REDIS_GEO_TLS') === 'true' || 
 *                               (redisUrl && redisUrl.startsWith('rediss://'));
 *
 *                 const redisOptions: any = {
 *                     maxRetriesPerRequest: null,
 *                     enableReadyCheck: false,
 *                     retryStrategy: (times) => {
 *                         if (times > 3) return null;
 *                         return Math.min(times * 200, 1000);
 *                     },
 *                 };
 *
 *                 if (useTls) {
 *                     redisOptions.tls = { rejectUnauthorized: false };
 *                 }
 *
 *                 const redis = redisUrl
 *                     ? new Redis(redisUrl, redisOptions)
 *                     : new Redis({
 *                         host: configService.get('REDIS_GEO_HOST'),
 *                         port: configService.get('REDIS_GEO_PORT', 6379),
 *                         password: configService.get('REDIS_GEO_PASSWORD'),
 *                         ...redisOptions,
 *                     });
 *
 *                 redis.on('error', (err) => {
 *                     console.error('Redis Geo Error:', err);
 *                 });
 *
 *                 return redis;
 *             },
 *             inject: [ConfigService],
 *         },
 *     ],
 *     exports: [REDIS_CLIENTS.CACHE, REDIS_CLIENTS.GEO],
 * })
 * export class RedisModule { }
 *
 * ============================================================================ */