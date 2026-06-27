import { PartialType } from '@nestjs/swagger';
import { CreatePermissionAuditLogDto } from './create-permission_audit_log.dto';

export class UpdatePermissionAuditLogDto extends PartialType(
  CreatePermissionAuditLogDto,
) {}
