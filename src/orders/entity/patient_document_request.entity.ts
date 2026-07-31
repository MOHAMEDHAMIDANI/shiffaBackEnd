import { AncillaryOrderEntity } from './ancillary_order.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('patient_document_request')
export class PatientDocumentRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id', unique: true })
  orderId: string;

  @Column({ type: 'varchar', length: 255 })
  requestTitle: string;

  @Column({ type: 'text', nullable: true })
  instructions: string;

  @Column({ type: 'timestamptz', nullable: true, name: 'due_date' })
  dueDate: Date | null;

  @Column({ type: 'text', nullable: true, name: 'uploaded_file_url' })
  uploadedFileUrl: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'uploaded_at' })
  uploadedAt: Date | null;
}
