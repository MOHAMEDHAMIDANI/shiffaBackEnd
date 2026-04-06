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
            useFactory: (configService: ConfigService) =>
                new Redis({
                    host: configService.get<string>('REDIS_CACHE_HOST', 'localhost'),
                    port: configService.get<number>('REDIS_CACHE_PORT', 6379),
                    password: configService.get<string>('REDIS_CACHE_PASSWORD'),
                    tls: configService.get('REDIS_CACHE_TLS') === 'true' ? {} : undefined,
                }),
            inject: [ConfigService],
        },
        {
            provide: REDIS_CLIENTS.GEO,
            useFactory: (configService: ConfigService) =>
                new Redis({
                    host: configService.get<string>('REDIS_GEO_HOST', 'localhost'),
                    port: configService.get<number>('REDIS_GEO_PORT', 6380),
                    password: configService.get<string>('REDIS_GEO_PASSWORD'),
                    tls: configService.get('REDIS_GEO_TLS') === 'true' ? {} : undefined,
                }),
            inject: [ConfigService],
        },
    ],
    exports: [REDIS_CLIENTS.CACHE, REDIS_CLIENTS.GEO],
})
export class RedisModule { }