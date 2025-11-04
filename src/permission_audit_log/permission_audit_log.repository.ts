import { Repository } from 'typeorm';
import { PermissionAuditLogEntity } from './entity/permission_audit_log.entity';


export class PermissionAuditLogRepository {
    constructor(
        private readonly permissionAuditLogRepository: Repository<PermissionAuditLogEntity>,
    ) {}
}
