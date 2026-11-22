import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * What platform admins did: every change made through /admin, and every time
 * an admin opened a person's 360 view (privacy trail).
 */
@Entity('admin_audit_log')
@Index(['createdAt'])
@Index(['actorId', 'createdAt'])
@Index(['targetType', 'targetId'])
export class AdminAuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'actor_id', nullable: true })
  actorId: string | null;

  @Column({ type: 'varchar', length: 30, name: 'actor_role', nullable: true })
  actorRole: string | null;

  /** e.g. POST /admin/applications/:id/approve, or VIEW_USER */
  @Column({ type: 'varchar', length: 160 })
  action: string;

  @Column({ type: 'varchar', length: 40, name: 'target_type', nullable: true })
  targetType: string | null;

  @Column({ type: 'varchar', length: 64, name: 'target_id', nullable: true })
  targetId: string | null;

  /** Request body with secrets removed, truncated */
  @Column({ type: 'jsonb', nullable: true })
  details: Record<string, any> | null;

  @Column({ type: 'int', name: 'status_code', nullable: true })
  statusCode: number | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
