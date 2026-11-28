import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { LabTestEntity } from './lab-test.entity';

export type LabItemStatus =
  | 'ORDERED'
  | 'COLLECTED'
  | 'IN_ANALYSIS'
  | 'TECH_VALIDATED'
  | 'BIO_VALIDATED'
  | 'CANCELLED';

/** One test of a lab order (panels are expanded into their tests). */
@Entity('lab_order_item')
export class LabOrderItemEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @Column({ name: 'test_id', type: 'uuid' }) testId: string;
  @ManyToOne(() => LabTestEntity)
  @JoinColumn({ name: 'test_id' })
  test?: LabTestEntity;
  @Column({ name: 'panel_id', type: 'uuid', nullable: true }) panelId: string | null;
  @Column({ name: 'catalog_item_id', type: 'uuid', nullable: true }) catalogItemId: string | null;
  @Column({ name: 'specimen_id', type: 'uuid', nullable: true }) specimenId: string | null;
  @Column({ type: 'varchar', length: 16, default: 'ORDERED' }) status: LabItemStatus;
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 }) price: string;
  @Column({ type: 'int', default: 0 }) sort: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
