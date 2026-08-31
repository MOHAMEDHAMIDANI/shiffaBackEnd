import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { RadiologyResultEntity } from './radiology_result.entity';
import { AncillaryOrderEntity } from './ancillary_order.entity';

@Entity('radiology_result_share')
@Index(['resultId', 'sharedWithClinicId'], { unique: true }) // idempotency
export class RadiologyResultShareEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'result_id' })
  resultId: string;

  @ManyToOne(() => RadiologyResultEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'result_id' })
  result: RadiologyResultEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string; // idempotency anchor

  @ManyToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'shared_with_clinic_id' })
  sharedWithClinicId: string; // the referring clinic

  @Column({ type: 'uuid', name: 'shared_with_user_id', nullable: true })
  sharedWithUserId: string | null; // the specific doctor (optional)

  @Column({ type: 'uuid', name: 'shared_by_clinic_id' })
  sharedByClinicId: string; // the radiology center

  @CreateDateColumn({ type: 'timestamptz', name: 'shared_at' })
  sharedAt: Date;
}
