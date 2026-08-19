import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { SubscriptionPlanEntity } from './subscription_plan.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';

@Entity('clinic_plan_override')
@Unique(['clinicId', 'planId'])
export class ClinicPlanOverrideEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ type: 'uuid', name: 'plan_id' })
  planId: string;

  @ManyToOne(() => SubscriptionPlanEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'plan_id' })
  plan: SubscriptionPlanEntity;

  /** Override: max doctors allowed (null = use base plan value) */
  @Column({ type: 'int', name: 'max_doctors', nullable: true })
  maxDoctors: number | null;

  /** Override: max branches allowed (null = use base plan value) */
  @Column({ type: 'int', name: 'max_branches', nullable: true })
  maxBranches: number | null;

  @Column({ type: 'int', name: 'max_pharmacies', nullable: true })
  maxPharmacies: number | null;

  @Column({ type: 'int', name: 'max_laboratories', nullable: true })
  maxLaboratories: number | null;

  @Column({ type: 'int', name: 'max_radiologies', nullable: true })
  maxRadiologies: number | null;

  /** Override: feature flags merged on top of base plan features (null = use base) */
  @Column({ type: 'jsonb', nullable: true })
  features: Record<string, boolean> | null;

  /** Override: custom yearly price for this clinic (null = use base plan price) */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'yearly_price_dzd',
    nullable: true,
  })
  yearlyPriceDZD: number | null;

  /** Admin note explaining why this override exists */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
