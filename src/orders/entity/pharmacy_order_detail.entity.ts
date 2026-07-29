import { AncillaryOrderEntity } from './ancillary_order.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('pharmacy_order_detail')
export class PharmacyOrderDetailEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id', unique: true })
  orderId: string;

  @ManyToOne(() => PrescriptionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'prescription_id' })
  prescription: PrescriptionEntity;

  @Column({ type: 'uuid', name: 'prescription_id', nullable: true })
  prescriptionId: string | null;

  @Column({ type: 'text', nullable: true, name: 'dispensing_notes' })
  dispensingNotes: string;

  @Column({ type: 'boolean', default: true, name: 'substitution_allowed' })
  substitutionAllowed: boolean;
}
