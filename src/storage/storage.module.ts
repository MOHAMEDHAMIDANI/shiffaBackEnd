import { Global, Module } from '@nestjs/common';
import { StorageService } from './storage.service';

/**
 * Global module — StorageService is injectable in every module
 * without explicit imports, just like SupabaseModule was.
 */
@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
