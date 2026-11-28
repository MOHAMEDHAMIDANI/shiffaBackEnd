import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { LabTestEntity } from './lab-test.entity';

/** Reference / critical range. clinic_id NULL = master range; set = a lab's own range. */
@Entity('lab_test_range')
export class LabTestRangeEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'test_id', type: 'uuid' }) testId: string;
  @ManyToOne(() => LabTestEntity, (t) => t.ranges, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTestEntity;
  @Column({ name: 'clinic_id', type: 'uuid', nullable: true }) clinicId: string | null;
  @Column({ type: 'varchar', length: 1, nullable: true }) sex: 'M' | 'F' | null;
  @Column({ name: 'age_min_days', type: 'int', nullable: true }) ageMinDays: number | null;
  @Column({ name: 'age_max_days', type: 'int', nullable: true }) ageMaxDays: number | null;
  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true }) low: string | null;
  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true }) high: string | null;
  @Column({ name: 'critical_low', type: 'numeric', precision: 12, scale: 4, nullable: true }) criticalLow: string | null;
  @Column({ name: 'critical_high', type: 'numeric', precision: 12, scale: 4, nullable: true }) criticalHigh: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) text: string | null;
}
