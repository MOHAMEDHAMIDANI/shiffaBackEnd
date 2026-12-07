import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { AccrualMode } from './leave-rules';

/** numeric columns come back as strings from pg */
const num = { to: (v: number) => v, from: (v: string | null) => (v == null ? v : Number(v)) };

/**
 * The facility's leave policy (one per clinic), decided by the owner: how many
 * days a year, earned monthly or yearly, the maximum balance, which leave types
 * use the balance. Created with the defaults (Algerian law) when first read.
 */
@Entity('leave_policy')
export class LeavePolicyEntity {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Index({ unique: true })
  @Column({ name: 'clinic_id', type: 'uuid' }) clinicId: string;

  @Column({ name: 'annual_days', type: 'numeric', precision: 5, scale: 2, default: 30, transformer: num }) annualDays: number;
  @Column({ type: 'varchar', length: 10, default: 'MONTHLY' }) accrual: AccrualMode;
  @Column({ name: 'max_balance', type: 'numeric', precision: 5, scale: 2, default: 45, transformer: num }) maxBalance: number;
  @Column({ name: 'consuming_types', type: 'text', array: true, default: () => "'{VACATION,PERSONAL,EMERGENCY}'" }) consumingTypes: string[];
  @Column({ name: 'advance_days', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: num }) advanceDays: number;
  @Column({ name: 'updated_by', type: 'uuid', nullable: true }) updatedBy: string | null;

  /** Members whose balance predates this row keep it and earn from this day on. */
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
