import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { InsurancePlanEntity } from './insurance_plan.entity';

@Entity('insurance_provider')
export class InsuranceProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'contact_email',
  })
  contactEmail: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    nullable: true,
    name: 'contact_phone',
  })
  contactPhone: string | null;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    name: 'default_discount_pct',
    default: 0,
  })
  defaultDiscountPct: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @OneToMany(() => InsurancePlanEntity, (plan) => plan.provider)
  plans: InsurancePlanEntity[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
