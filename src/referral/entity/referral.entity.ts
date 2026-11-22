import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum ReferralMode {
  /** Colleague in the same clinic: notified, patient appears in their list. */
  INTERNAL = 'INTERNAL',
  /** Shiffa doctor outside the clinic: chat card + time-limited document access. */
  NETWORK = 'NETWORK',
  /** Printed orientation letter the patient takes to any doctor. */
  PAPER = 'PAPER',
}

export enum ReferralStatus {
  SENT = 'SENT',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum ReferralUrgency {
  ROUTINE = 'ROUTINE',
  URGENT = 'URGENT',
  EMERGENCY = 'EMERGENCY',
}

/** A clinical item (note, prescription, order, letter) attached to the referral. */
export interface ReferralSharedItem {
  kind: 'NOTE' | 'PRESCRIPTION' | 'ORDER' | 'LETTER' | 'VISIT';
  id: string;
  label?: string;
}

@Entity('referral')
@Index(['toUserId', 'status'])
@Index(['fromUserId', 'status'])
@Index(['patientId'])
export class ReferralEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  // ── sender ──
  @Column({ type: 'uuid', name: 'from_doctor_id' })
  fromDoctorId: string;

  @Column({ type: 'uuid', name: 'from_user_id' })
  fromUserId: string;

  @Column({ type: 'uuid', name: 'from_clinic_id', nullable: true })
  fromClinicId: string | null;

  @Column({ type: 'uuid', name: 'from_branch_id', nullable: true })
  fromBranchId: string | null;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  // ── recipient (null for PAPER) ──
  @Column({ type: 'uuid', name: 'to_doctor_id', nullable: true })
  toDoctorId: string | null;

  @Column({ type: 'uuid', name: 'to_user_id', nullable: true })
  toUserId: string | null;

  @Column({ type: 'uuid', name: 'to_clinic_id', nullable: true })
  toClinicId: string | null;

  /** PAPER: free-text recipient ("Cardiologue", "Dr X, CHU Mustapha"). */
  @Column({ type: 'varchar', length: 255, name: 'to_name', nullable: true })
  toName: string | null;

  @Column({ type: 'enum', enum: ReferralMode })
  mode: ReferralMode;

  @Column({ type: 'varchar', length: 120, nullable: true })
  specialty: string | null;

  @Column({ type: 'enum', enum: ReferralUrgency, default: ReferralUrgency.ROUTINE })
  urgency: ReferralUrgency;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'text', name: 'clinical_summary', nullable: true })
  clinicalSummary: string | null;

  /** The question the referring doctor wants answered. */
  @Column({ type: 'text', nullable: true })
  question: string | null;

  @Column({ type: 'uuid', array: true, name: 'shared_document_ids', default: () => "'{}'" })
  sharedDocumentIds: string[];

  @Column({ type: 'jsonb', name: 'shared_items', default: () => "'[]'" })
  sharedItems: ReferralSharedItem[];

  @Column({ type: 'enum', enum: ReferralStatus, default: ReferralStatus.SENT })
  status: ReferralStatus;

  @Column({ type: 'text', name: 'response_note', nullable: true })
  responseNote: string | null;

  @Column({ type: 'uuid', name: 'conversation_id', nullable: true })
  conversationId: string | null;

  @Column({ type: 'uuid', name: 'letter_id', nullable: true })
  letterId: string | null;

  /** NETWORK: when the receiving doctor's document access ends. */
  @Column({ type: 'timestamptz', name: 'access_expires_at', nullable: true })
  accessExpiresAt: Date | null;

  @Column({ type: 'timestamptz', name: 'responded_at', nullable: true })
  respondedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
