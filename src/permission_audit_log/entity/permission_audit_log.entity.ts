import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('permission_audit_log')
export class PermissionAuditLogEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
