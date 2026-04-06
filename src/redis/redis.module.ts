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
                    host: configService.get('REDIS_CACHE_HOST'),
                    port: configService.get('REDIS_CACHE_PORT', 6379),
                    password: configService.get('REDIS_CACHE_PASSWORD'),
                }),
            inject: [ConfigService],
        },
        {
            provide: REDIS_CLIENTS.GEO,
            useFactory: (configService: ConfigService) =>
                new Redis({
                    host: configService.get('REDIS_GEO_HOST'),
                    port: configService.get('REDIS_GEO_PORT', 6379),
                    password: configService.get('REDIS_GEO_PASSWORD'),
                }),
            inject: [ConfigService],
        },
    ],
    exports: [REDIS_CLIENTS.CACHE, REDIS_CLIENTS.GEO],
})
export class RedisModule { }