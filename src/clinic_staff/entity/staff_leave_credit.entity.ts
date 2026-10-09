import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { ClinicStaffEntity } from './clinic_staff.entity';
import { UserEntity } from 'src/user/entity/user.entity';

export enum StaffLeaveCreditType {
  GRANT = 'GRANT',
  DEDUCT = 'DEDUCT',
  RESET = 'RESET',
}

/**
 * Tracks leave credit transactions for clinic staff members.
 * Each row is an immutable ledger entry; the current balance is the
 * running sum of all entries for a given staffId.
 */
@Entity('staff_leave_credit_transaction')
@Index(['staffId'])
export class StaffLeaveCreditTransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicStaffEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: ClinicStaffEntity;

  @Index()
  @Column({ name: 'staff_id' })
  staffId: string;

  /** Positive = credit granted; Negative = credit deducted */
  @Column({ type: 'numeric', precision: 5, scale: 1 })
  amount: number;

  @Column({ type: 'enum', enum: StaffLeaveCreditType })
  transactionType: StaffLeaveCreditType;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  /** Who performed this transaction (owner or delegated staff) */
  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'granted_by_id' })
  grantedBy: UserEntity;

  @Column({ name: 'granted_by_id', nullable: true })
  grantedById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
