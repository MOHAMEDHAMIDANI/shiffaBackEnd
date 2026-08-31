import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

@Entity('subscription_plan')
export class SubscriptionPlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  name: string;

  @Column({ type: 'enum', enum: SubscriptionPlanTier })
  tier: SubscriptionPlanTier;

  @Column({ type: 'int', name: 'max_doctors', default: 1 })
  maxDoctors: number;

  @Column({ type: 'int', name: 'max_branches', default: 1 })
  maxBranches: number;

  @Column({ type: 'int', name: 'max_pharmacies', default: 0 })
  maxPharmacies: number;

  @Column({ type: 'int', name: 'max_laboratories', default: 0 })
  maxLaboratories: number;

  @Column({ type: 'int', name: 'max_radiologies', default: 0 })
  maxRadiologies: number;

  /** jsonb: { inpatient: true, billing: true, analytics: true, ... } */
  @Column({ type: 'jsonb', default: {} })
  features: Record<string, boolean>;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'yearly_price_dzd',
    default: 0,
  })
  yearlyPriceDZD: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
