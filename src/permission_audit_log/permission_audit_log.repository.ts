import { EntityRepository, Repository } from 'typeorm';
import { PermissionAuditLogEntity } from './entity/permission_audit_log.entity';

@EntityRepository(PermissionAuditLogEntity)
export class PermissionAuditLogRepository extends Repository<PermissionAuditLogEntity> {}
