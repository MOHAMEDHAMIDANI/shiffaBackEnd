import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { DoctorLeaveRequestEntity } from './doctor_leave.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';

/**
 * 📊 LEAVE CREDIT TRANSACTION ENTITY
 * Immutable ledger for tracking leave credit changes with full audit trail.
 *
 * Transaction types:
 * - ACCRUAL: Credits added (monthly/yearly accrual)
 * - DEDUCTION: Credits used (leave approved)
 * - ADJUSTMENT: Manual adjustment by admin
 * - REVERSAL: Undo a previous transaction (leave cancelled)
 * - CARRYOVER: Credits carried over to new period
 */
export enum LeaveCreditTransactionType {
  ACCRUAL = 'ACCRUAL',
  DEDUCTION = 'DEDUCTION',
  ADJUSTMENT = 'ADJUSTMENT',
  REVERSAL = 'REVERSAL',
  CARRYOVER = 'CARRYOVER',
}

@Entity('leave_credit_transactions')
@Index(['doctorId', 'createdAt'])
@Index(['branchAssociationId', 'createdAt'])
@Index(['leaveRequestId'])
export class LeaveCreditTransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => DoctorBranchAssociationEntity, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'branch_association_id' })
  branchAssociation: DoctorBranchAssociationEntity;

  @Column({ name: 'branch_association_id', nullable: true })
  branchAssociationId: string;

  /**
   * The change in credits (positive = credit added, negative = credit used).
   * Days, to the hundredth (monthly earning: 2.5 days).
   */
  @Column({ type: 'numeric', precision: 7, scale: 2, transformer: { to: (v: number) => v, from: (v: string | null) => (v == null ? (v as any) : Number(v)) } })
  change: number;

  /**
   * Running balance after this transaction (cached for quick lookups)
   */
  @Column({ type: 'numeric', precision: 7, scale: 2, transformer: { to: (v: number) => v, from: (v: string | null) => (v == null ? (v as any) : Number(v)) } })
  balanceAfter: number;

  /** Period earned (ACCRUAL:M:2026-03…): one row per period, never twice. */
  @Column({ name: 'cycle_key', type: 'varchar', length: 40, nullable: true })
  cycleKey: string | null;

  @Column({
    type: 'enum',
    enum: LeaveCreditTransactionType,
  })
  transactionType: LeaveCreditTransactionType;

  @Column({ type: 'text', nullable: true })
  reason: string;

  @ManyToOne(() => DoctorLeaveRequestEntity, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'leave_request_id' })
  leaveRequest: DoctorLeaveRequestEntity;

  @Column({ name: 'leave_request_id', nullable: true })
  leaveRequestId: string;

  /**
   * Reference to the transaction being reversed (for REVERSAL type)
   */
  @Column({ name: 'reversed_transaction_id', nullable: true })
  reversedTransactionId: string;

  @Column({ name: 'created_by', nullable: true })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
