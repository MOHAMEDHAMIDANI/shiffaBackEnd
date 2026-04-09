/**
 * ============================================================================
 * Memory Cache Module — Global module providing in-memory cache
 * ============================================================================
 * Replaces Redis CACHE client. Import this module once in AppModule.
 * Since it's @Global, MemoryCacheService is available everywhere.
 * ============================================================================
 */

import { Global, Module } from '@nestjs/common';
import { MemoryCacheService } from './memory-cache.service';

/**
 * Token used for injection — matches the old REDIS_CLIENTS.CACHE token
 * so that services can switch with minimal code changes.
 */
export const MEMORY_CACHE = 'MEMORY_CACHE';

@Global()
@Module({
  providers: [
    MemoryCacheService,
    {
      provide: MEMORY_CACHE,
      useExisting: MemoryCacheService,
    },
  ],
  exports: [MemoryCacheService, MEMORY_CACHE],
})
export class MemoryCacheModule {}
