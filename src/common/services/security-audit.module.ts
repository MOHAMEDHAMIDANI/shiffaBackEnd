import { Module } from '@nestjs/common';
import { SecurityAuditService } from './security-audit.service';
import { MemoryCacheModule } from 'src/cache/memory-cache.module';

@Module({
  imports: [MemoryCacheModule],
  providers: [SecurityAuditService],
  exports: [SecurityAuditService],
})
export class SecurityAuditModule {}

