import { AncillaryOrderEntity } from './ancillary_order.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('lab_result')
export class LabResultEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id', unique: true })
  orderId: string;

  /** Structured results: [{ testName, value, unit, referenceRange, isAbnormal }] */
  @Column({ type: 'jsonb', default: [] })
  resultsData: any[];

  /** URL to full PDF report if uploaded by lab */
  @Column({ type: 'text', nullable: true, name: 'pdf_url' })
  pdfUrl: string | null;

  /** Who performed the test */
  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'performed_by_id' })
  performedBy: UserEntity;

  @Column({ type: 'uuid', name: 'performed_by_id', nullable: true })
  performedById: string | null;

  /** When the result was interpreted/finalized */
  @Column({ type: 'timestamptz', name: 'interpreted_at', nullable: true })
  interpretedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** Flag for critical/abnormal values */
  @Column({ type: 'boolean', default: false, name: 'has_critical_values' })
  hasCriticalValues: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
