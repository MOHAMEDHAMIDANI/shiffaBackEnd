import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';

export enum FamilyLinkKind {
  /** The patient has no account and is managed by the grantee. */
  GUARDIAN = 'GUARDIAN',
  /** The patient has an account and invited the grantee. */
  DELEGATE = 'DELEGATE',
}

export enum FamilyRelation {
  CHILD = 'CHILD',
  PARENT = 'PARENT',
  SPOUSE = 'SPOUSE',
  SIBLING = 'SIBLING',
  GRANDPARENT = 'GRANDPARENT',
  GRANDCHILD = 'GRANDCHILD',
  OTHER = 'OTHER',
}

/** Ordered: each level includes the previous ones. */
export enum FamilyPermission {
  VIEW = 'VIEW',
  BOOK = 'BOOK',
  MANAGE = 'MANAGE',
}

export const FAMILY_PERMISSION_RANK: Record<FamilyPermission, number> = {
  [FamilyPermission.VIEW]: 1,
  [FamilyPermission.BOOK]: 2,
  [FamilyPermission.MANAGE]: 3,
};

export enum FamilyLinkStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  DECLINED = 'DECLINED',
  REVOKED = 'REVOKED',
  EXPIRED = 'EXPIRED',
}

@Entity('family_link')
@Index('idx_family_link_grantee', ['granteeUserId', 'status'])
export class FamilyLinkEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: PatientEntity;

  @Column({ name: 'grantee_user_id', type: 'uuid', nullable: true })
  granteeUserId: string | null;

  @Column({ type: 'varchar', length: 12 })
  kind: FamilyLinkKind;

  @Column({ type: 'varchar', length: 16, default: FamilyRelation.OTHER })
  relation: FamilyRelation;

  @Column({ type: 'varchar', length: 8, default: FamilyPermission.VIEW })
  permission: FamilyPermission;

  @Column({ type: 'varchar', length: 10, default: FamilyLinkStatus.PENDING })
  status: FamilyLinkStatus;

  @Column({ name: 'invite_token_hash', type: 'varchar', length: 64, nullable: true, select: false })
  inviteTokenHash: string | null;

  @Column({ name: 'invite_target_hash', type: 'varchar', length: 64, nullable: true, select: false })
  inviteTargetHash: string | null;

  @Column({ name: 'invited_by_user_id', type: 'uuid', nullable: true })
  invitedByUserId: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ name: 'accepted_at', type: 'timestamptz', nullable: true })
  acceptedAt: Date | null;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revoked_by_user_id', type: 'uuid', nullable: true })
  revokedByUserId: string | null;

  @Column({ name: 'notify_copy', type: 'boolean', default: false })
  notifyCopy: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
