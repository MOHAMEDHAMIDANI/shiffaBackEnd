import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { LabTestRangeEntity } from './lab-test-range.entity';

export type LabResultType = 'NUMERIC' | 'TEXT' | 'CHOICE' | 'CALCULATED';

/**
 * Test catalog: shared master tests (clinic_id NULL, seeded from src/lab/seed/lab-master.data.ts)
 * and a laboratory's own tests (clinic_id set). Codes are unique among master tests and per lab.
 */
@Entity('lab_test')
export class LabTestEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 30 }) code: string;
  @Column({ name: 'clinic_id', type: 'uuid', nullable: true }) clinicId: string | null;
  @Column({ name: 'loinc_code', type: 'varchar', length: 20, nullable: true }) loincCode: string | null;
  @Column({ name: 'name_fr', type: 'varchar', length: 160 }) nameFr: string;
  @Column({ name: 'name_en', type: 'varchar', length: 160, nullable: true }) nameEn: string | null;
  @Column({ name: 'name_ar', type: 'varchar', length: 160, nullable: true }) nameAr: string | null;
  @Column({ type: 'text', array: true, default: '{}' }) synonyms: string[];
  @Column({ type: 'varchar', length: 20 }) section: string;
  @Column({ name: 'specimen_type', type: 'varchar', length: 30, default: 'BLOOD' }) specimenType: string;
  @Column({ type: 'varchar', length: 20, default: 'SEC' }) tube: string;
  @Column({ type: 'varchar', length: 30, nullable: true }) unit: string | null;
  @Column({ name: 'result_type', type: 'varchar', length: 12, default: 'NUMERIC' }) resultType: LabResultType;
  @Column({ type: 'jsonb', nullable: true }) choices: Array<{ value: string; abnormal?: boolean }> | null;
  @Column({ type: 'varchar', length: 30, nullable: true }) formula: string | null;
  @Column({ type: 'int', default: 2 }) decimals: number;
  @Column({ type: 'boolean', default: false }) fasting: boolean;
  @Column({ name: 'tat_hours', type: 'int', default: 24 }) tatHours: number;
  @Column({ name: 'delta_pct', type: 'numeric', precision: 6, scale: 2, nullable: true }) deltaPct: string | null;
  @Column({ type: 'int', default: 0 }) sort: number;
  @Column({ type: 'boolean', default: true }) active: boolean;

  @OneToMany(() => LabTestRangeEntity, (r) => r.test) ranges?: LabTestRangeEntity[];
}
