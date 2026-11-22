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
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { SubscriptionPlanEntity } from './subscription_plan.entity';

export enum SubscriptionPaymentStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum SubscriptionPaymentMethod {
  BANK_TRANSFER = 'BANK_TRANSFER',
  CCP = 'CCP',
  CASH = 'CASH',
  CHEQUE = 'CHEQUE',
  OTHER = 'OTHER',
}

/**
 * A payment for a facility's platform subscription.
 * A PENDING row is a renewal request sent by the facility; an admin confirms
 * it (extends the subscription) or rejects it. Admins can also record a
 * payment directly (created as CONFIRMED).
 */
@Entity('subscription_payment')
@Index(['clinicId', 'status'])
@Index(['status', 'createdAt'])
export class SubscriptionPaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ type: 'uuid', name: 'plan_id', nullable: true })
  planId: string | null;

  @ManyToOne(() => SubscriptionPlanEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'plan_id' })
  plan: SubscriptionPlanEntity | null;

  @Column({ type: 'int', default: 12 })
  months: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    name: 'amount_dzd',
    default: 0,
    transformer: {
      to: (v: number) => v,
      from: (v: string | null) => (v == null ? 0 : Number(v)),
    },
  })
  amountDZD: number;

  @Column({
    type: 'varchar',
    length: 20,
    default: SubscriptionPaymentMethod.BANK_TRANSFER,
  })
  method: SubscriptionPaymentMethod;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference: string | null;

  @Column({ type: 'text', name: 'receipt_url', nullable: true })
  receiptUrl: string | null;

  @Column({
    type: 'varchar',
    length: 12,
    default: SubscriptionPaymentStatus.PENDING,
  })
  status: SubscriptionPaymentStatus;

  @Column({ type: 'timestamptz', name: 'period_start', nullable: true })
  periodStart: Date | null;

  @Column({ type: 'timestamptz', name: 'period_end', nullable: true })
  periodEnd: Date | null;

  @Column({ type: 'uuid', name: 'requested_by_id', nullable: true })
  requestedById: string | null;

  @Column({ type: 'uuid', name: 'confirmed_by_id', nullable: true })
  confirmedById: string | null;

  @Column({ type: 'timestamptz', name: 'confirmed_at', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'text', name: 'rejection_reason', nullable: true })
  rejectionReason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
