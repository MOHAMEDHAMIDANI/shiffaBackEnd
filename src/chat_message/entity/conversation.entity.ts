import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ConversationType } from 'src/common/enum/all.enum';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('conversation')
@Index(['type', 'clinicId', 'branchId'])
@Index(['type', 'isGroup'])
export class ConversationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'enum', enum: ConversationType })
  type: ConversationType;

  @ManyToOne(() => ClinicEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id', nullable: true })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'boolean', default: false })
  isGroup: boolean;

  // ⭐ NEW: Restrict to clinic staff only
  @Column({ type: 'boolean', default: false })
  isClinicStaffOnly: boolean;

  @Column({ type: 'boolean', default: false })
  isPermanent: boolean;

  @Column({ type: 'boolean', default: false })
  isPinnedByDefault: boolean;

  @Column({ type: 'uuid', nullable: true })
  patientId: string;

  @Column({ type: 'uuid', nullable: true })
  doctorId: string;

  @Column({ type: 'uuid', nullable: true })
  appointmentId: string;

  /** PHARMACY_DOCTOR threads are scoped to one prescription. */
  @Column({ name: 'prescription_id', type: 'uuid', nullable: true })
  prescriptionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string;

  /** ACTIVE, or PENDING / DECLINED for a patient's chat request to a doctor. */
  @Column({ name: 'request_status', type: 'varchar', length: 12, default: 'ACTIVE' })
  requestStatus: 'ACTIVE' | 'PENDING' | 'DECLINED';

  /** User who sent the chat request (the patient). */
  @Column({ name: 'requested_by', type: 'uuid', nullable: true })
  requestedBy: string | null;

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastMessageAt: Date;

  @Column({ type: 'boolean', default: true })
  allowVoiceMessages: boolean;

  @Column({ type: 'boolean', default: true })
  allowFileSharing: boolean;

  @Column({ type: 'integer', default: 0 })
  messageCount: number;

  @Column({ type: 'integer', default: 0 })
  participantCount: number;

  @Column({ type: 'boolean', default: false })
  isArchived: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  archivedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
