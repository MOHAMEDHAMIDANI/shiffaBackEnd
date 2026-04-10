import { Module, Global } from '@nestjs/common';
import { MemoryCacheService } from 'src/cache/memory-cache.service';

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
    providers: [
        {
            provide: REDIS_CLIENTS.CACHE,
            useExisting: MemoryCacheService,
        },
        {
            provide: REDIS_CLIENTS.GEO,
            useExisting: MemoryCacheService,
        },
    ],
    exports: [REDIS_CLIENTS.CACHE, REDIS_CLIENTS.GEO],
})
export class RedisModule { }