import {
  Column,
  Entity,
  ManyToOne,
  JoinColumn,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';
import { InsuranceProviderEntity } from './insurance_provider.entity';

@Entity('insurance_plan')
export class InsurancePlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'provider_id' })
  providerId: string;

  @ManyToOne(() => InsuranceProviderEntity, (provider) => provider.plans, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'provider_id' })
  provider: InsuranceProviderEntity;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'coverage_pct' })
  coveragePct: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'max_coverage_amount',
    nullable: true,
  })
  maxCoverageAmount: number | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
