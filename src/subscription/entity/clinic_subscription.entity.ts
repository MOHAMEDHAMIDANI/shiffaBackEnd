import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
  OneToOne,
} from 'typeorm';
import { SubscriptionStatus } from 'src/common/enum/all.enum';
import { SubscriptionPlanEntity } from './subscription_plan.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';

@Entity('clinic_subscription')
@Index(['clinicId'], { unique: true })
export class ClinicSubscriptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => ClinicEntity, (clinic) => clinic.subscription)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ type: 'uuid', name: 'clinic_id', unique: true })
  clinicId: string;

  @Column({ type: 'uuid', name: 'plan_id' })
  planId: string;

  @ManyToOne(() => SubscriptionPlanEntity)
  @JoinColumn({ name: 'plan_id' })
  plan: SubscriptionPlanEntity;

  @Column({
    type: 'enum',
    enum: SubscriptionStatus,
    default: SubscriptionStatus.TRIAL,
  })
  status: SubscriptionStatus;

  @Column({ type: 'timestamptz', name: 'start_date' })
  startDate: Date;

  @Column({ type: 'timestamptz', name: 'end_date', nullable: true })
  endDate: Date | null;

  @Column({ type: 'timestamptz', name: 'trial_ends_at', nullable: true })
  trialEndsAt: Date | null;

  /** Grace period in days after end_date before EXPIRED */
  @Column({ type: 'int', name: 'grace_period_days', default: 7 })
  gracePeriodDays: number;

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
