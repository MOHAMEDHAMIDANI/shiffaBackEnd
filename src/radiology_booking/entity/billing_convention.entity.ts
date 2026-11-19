import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const num = { to: (v: any) => v, from: (v: any) => (v === null || v === undefined ? null : Number(v)) };

/** A third-party payer of a center (CNAS, CASNOS, company, mutual). */
@Entity('billing_convention')
@Index('IDX_billing_convention_clinic', ['clinicId'])
export class BillingConventionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  /** CNAS | CASNOS | COMPANY | MUTUAL | OTHER */
  @Column({ type: 'varchar', length: 20, default: 'OTHER' })
  type: string;

  @Column({ type: 'numeric', precision: 5, scale: 2, name: 'coverage_pct', default: 0, transformer: num })
  coveragePct: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, name: 'cap_per_exam', nullable: true, transformer: num })
  capPerExam: number | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
