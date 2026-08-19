import { AncillaryOrderEntity } from './ancillary_order.entity';
import { radiology_modality } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('radiology_order_detail')
export class RadiologyOrderDetailEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id', unique: true })
  orderId: string;

  @Column({ type: 'enum', enum: radiology_modality })
  modality: radiology_modality;

  @Column({ type: 'varchar', length: 150, name: 'body_region' })
  bodyRegion: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  laterality: string; // LEFT, RIGHT, BILATERAL, NA

  @Column({ type: 'boolean', default: false, name: 'contrast_required' })
  contrastRequired: boolean;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'contrast_agent',
  })
  contrastAgent: string | null;

  @Column({
    type: 'boolean',
    default: false,
    name: 'contrast_allergies_checked',
  })
  contrastAllergiesChecked: boolean;

  @Column({ type: 'boolean', default: false, name: 'pregnancy_screened' })
  pregnancyScreened: boolean;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    nullable: true,
    name: 'creatinine_level',
  })
  creatinineLevel: number | null;

  @Column({ type: 'text', nullable: true, name: 'clinical_history_summary' })
  clinicalHistorySummary: string;

  @Column({ type: 'boolean', default: false, name: 'prior_imaging_available' })
  priorImagingAvailable: boolean;

  @Column({ type: 'text', nullable: true, name: 'prior_imaging_notes' })
  priorImagingNotes: string;

  @Column({ type: 'boolean', default: false, name: 'transport_required' })
  transportRequired: boolean;

  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'transport_mode',
  })
  transportMode: string | null; // WALK, WHEELCHAIR, STRETCHER

  @Column({ type: 'text', nullable: true, name: 'protocol_override' })
  protocolOverride: string;
}
