import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { LabRequestEntity } from './lab_request.entity';

@Entity('lab_result')
export class LabResultEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => LabRequestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lab_request_id' })
  labRequest: LabRequestEntity;

  @Index()
  @Column({ name: 'lab_request_id', type: 'uuid' })
  labRequestId: string;

  /** Structured results: [{ testName, value, unit, referenceRange, isAbnormal }] */
  @Column({ type: 'jsonb', default: [] })
  resultsData: any[];

  /** URL to full PDF report */
  @Column({ type: 'text', nullable: true })
  pdfUrl: string;

  /** Who performed the test */
  @Column({ type: 'uuid', name: 'performed_by_id', nullable: true })
  performedById: string | null;

  /** When the result was interpreted/finalized */
  @Column({ type: 'timestamptz', name: 'interpreted_at', nullable: true })
  interpretedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** Flag for critical/abnormal values */
  @Column({ type: 'boolean', default: false })
  hasCriticalValues: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
