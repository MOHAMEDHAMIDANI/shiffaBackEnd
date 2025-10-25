import { DocumentPermissionEntity } from 'src/document_permission/entity/document_permission.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';


@Entity('permission_audit_log')
export class PermissionAuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DocumentPermissionEntity, { nullable: true })
  @JoinColumn({ name: 'permission_id' })
  permission: DocumentPermissionEntity;

  @Column({ name: 'permission_id', nullable: true })
  @Index()
  permissionId: string;

  @Column({ type: 'varchar', length: 20 })
  action: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'changed_by' })
  changedBy: UserEntity;

  @Column({ name: 'changed_by' })
  @Index()
  changedById: string;

  @CreateDateColumn({ type: 'timestamptz' })
  @Index()
  changedAt: Date;

  @Column({ type: 'json', nullable: true })
  oldValues: any;

  @Column({ type: 'json', nullable: true })
  newValues: any;
}