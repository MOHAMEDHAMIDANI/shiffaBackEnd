import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type PageTargetKind = 'ROLE' | 'SERVICE_ROLE' | 'PERSON';
export type PagePriority = 'NORMAL' | 'URGENT' | 'EMERGENCY';
export type PageStatus = 'SENT' | 'ACKED' | 'ESCALATED' | 'RESOLVED' | 'CANCELLED';

/**
 * A page: someone (a nurse at a bed…) calls a role ("any nurse of the branch"), a role of a
 * service ("cardiology doctor on duty") or a named person. Recipients hear an alarm until one
 * answers "On my way"; without an answer the page escalates (head of service, then managers).
 */
@Entity('page_alert')
@Index('IDX_page_alert_clinic_created', ['clinicId', 'createdAt'])
export class PageAlertEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', name: 'service_id', nullable: true })
  serviceId: string | null;

  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  @Column({ type: 'uuid', name: 'bed_id', nullable: true })
  bedId: string | null;

  @Column({ type: 'uuid', name: 'admission_id', nullable: true })
  admissionId: string | null;

  /** Where to come (service · ward · room/bed), as shown to the recipient */
  @Column({ type: 'varchar', length: 200, nullable: true })
  location: string | null;

  @Column({ type: 'varchar', length: 12, default: 'URGENT' })
  priority: PagePriority;

  @Column({ type: 'varchar', length: 500 })
  reason: string;

  @Column({ type: 'varchar', length: 14, name: 'target_kind' })
  targetKind: PageTargetKind;

  /** ROLE: clinic staff role or custom role id · SERVICE_ROLE: HEAD / DOCTOR / RESIDENT / HEAD_NURSE / NURSE */
  @Column({ type: 'varchar', length: 60, name: 'target_role', nullable: true })
  targetRole: string | null;

  @Column({ type: 'uuid', name: 'target_user_id', nullable: true })
  targetUserId: string | null;

  @Column({ type: 'uuid', array: true, default: '{}' })
  recipients: string[];

  @Index('IDX_page_alert_status')
  @Column({ type: 'varchar', length: 12, default: 'SENT' })
  status: PageStatus;

  @Column({ type: 'uuid', name: 'acked_by_id', nullable: true })
  ackedById: string | null;

  @Column({ type: 'timestamptz', name: 'acked_at', nullable: true })
  ackedAt: Date | null;

  /** Who declined ("can't come"), so escalation skips them */
  @Column({ type: 'uuid', array: true, default: '{}', name: 'declined_by' })
  declinedBy: string[];

  @Column({ type: 'int', name: 'escalation_level', default: 0 })
  escalationLevel: number;

  @Column({ type: 'int', name: 'escalate_after_min', default: 5 })
  escalateAfterMin: number;

  @Column({ type: 'uuid', name: 'created_by_id' })
  createdById: string;

  @Column({ type: 'timestamptz', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
