import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { LabTestEntity } from './lab-test.entity';
import { LabPanelEntity } from './lab-panel.entity';

/** A test or panel a lab offers, with its price. */
@Entity('lab_catalog_item')
export class LabCatalogItemEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'clinic_id', type: 'uuid' }) clinicId: string;
  @Column({ name: 'test_id', type: 'uuid', nullable: true }) testId: string | null;
  @ManyToOne(() => LabTestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'test_id' })
  test?: LabTestEntity | null;
  @Column({ name: 'panel_id', type: 'uuid', nullable: true }) panelId: string | null;
  @ManyToOne(() => LabPanelEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'panel_id' })
  panel?: LabPanelEntity | null;
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 }) price: string;
  @Column({ name: 'tat_hours', type: 'int', nullable: true }) tatHours: number | null;
  @Column({ type: 'boolean', default: false }) outsourced: boolean;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
