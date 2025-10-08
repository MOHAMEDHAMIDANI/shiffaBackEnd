import Redis from 'ioredis';
import { Module, Global } from '@nestjs/common';

export const REDIS_CLIENTS = {
    CACHE: 'REDIS_CACHE',
    GEO: 'REDIS_GEO',
};

@Global()
@Module({
    providers: [
        {
            provide: REDIS_CLIENTS.CACHE,
            useFactory: () =>
                new Redis({
                    host: process.env.REDIS_CACHE_HOST || 'host.docker.internal',
                    port: parseInt(process.env.REDIS_CACHE_PORT || '6379', 10),
                }),
        },
        {
            provide: REDIS_CLIENTS.GEO,
            useFactory: () =>
                new Redis({
                    host: process.env.REDIS_GEO_HOST || 'host.docker.internal',
                    port: parseInt(process.env.REDIS_GEO_PORT || '6380', 10),
                }),
        },
    ],
    exports: [REDIS_CLIENTS.CACHE, REDIS_CLIENTS.GEO],
})
export class RedisModule { }