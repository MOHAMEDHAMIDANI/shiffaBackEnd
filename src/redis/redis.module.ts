import Redis from 'ioredis';
import { Module, Global } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

export const REDIS_CLIENTS = {
    CACHE: 'REDIS_CACHE',
    GEO: 'REDIS_GEO',
};

@Global()
@Module({
    imports: [ConfigModule],
    providers: [
        {
            provide: REDIS_CLIENTS.CACHE,
            useFactory: (configService: ConfigService) => {
                const redis = new Redis({
                    host: configService.get('REDIS_CACHE_HOST'),
                    port: configService.get('REDIS_CACHE_PORT', 6379),
                    password: configService.get('REDIS_CACHE_PASSWORD'),
                    tls: {
                        rejectUnauthorized: false,
                    },
                    maxRetriesPerRequest: null,
                    enableReadyCheck: false,
                    retryStrategy: (times) => {
                        if (times > 3) return null;
                        return Math.min(times * 200, 1000);
                    },
                });

                redis.on('error', (err) => {
                    console.error('Redis Cache Error:', err);
                });

                return redis;
            },
            inject: [ConfigService],
        },
        {
            provide: REDIS_CLIENTS.GEO,
            useFactory: (configService: ConfigService) => {
                const redis = new Redis({
                    host: configService.get('REDIS_GEO_HOST'),
                    port: configService.get('REDIS_GEO_PORT', 6379),
                    password: configService.get('REDIS_GEO_PASSWORD'),
                    tls: {
                        rejectUnauthorized: false,
                    },
                    maxRetriesPerRequest: null,
                    enableReadyCheck: false,
                    retryStrategy: (times) => {
                        if (times > 3) return null;
                        return Math.min(times * 200, 1000);
                    },
                });

                redis.on('error', (err) => {
                    console.error('Redis Geo Error:', err);
                });

                return redis;
            },
            inject: [ConfigService],
        },
    ],
    exports: [REDIS_CLIENTS.CACHE, REDIS_CLIENTS.GEO],
})
export class RedisModule { }