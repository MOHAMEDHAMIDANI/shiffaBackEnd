import { Module } from '@nestjs/common';
import { PermissionAuditLogController } from './permission_audit_log.controller';
import { PermissionAuditLogService } from './permission_audit_log.service';

@Module({
  controllers: [PermissionAuditLogController],
  providers: [PermissionAuditLogService],
})
export class PermissionAuditLogModule {}
