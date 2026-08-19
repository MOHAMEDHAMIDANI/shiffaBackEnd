import { AncillaryOrderEntity } from './ancillary_order.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('lab_order_detail')
export class LabOrderDetailEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id', unique: true })
  orderId: string;

  /** JSONB: [{ testName, testCode, category, price }] */
  @Column({ type: 'jsonb', default: [] })
  requestedTests: any[];

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'specimen_type',
  })
  specimenType: string; // BLOOD, URINE, STOOL, CSF, TISSUE, SWAB, OTHER

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'collection_method',
  })
  collectionMethod: string; // WALK_IN, HOME_VISIT, INPATIENT

  @Column({ type: 'boolean', default: false, name: 'fasting_required' })
  fastingRequired: boolean;

  @Column({ type: 'timestamptz', nullable: true, name: 'estimated_completion' })
  estimatedCompletion: Date | null;
}
