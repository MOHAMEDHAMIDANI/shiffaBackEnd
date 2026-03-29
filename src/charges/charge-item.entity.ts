import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { ChargeEntity } from './charge.entity';

@Entity('charge_items')
export class ChargeItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  chargeId: string;

  @ManyToOne(() => ChargeEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'chargeId' })
  charge: ChargeEntity;

  /** Label shown on receipt, e.g. "Consultation générale" */
  @Column({ type: 'varchar', length: 255 })
  label: string;

  @Column({ type: 'integer', default: 1 })
  quantity: number;

  /** Unit price in DZD */
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  unitPrice: number;

  /** Total = quantity * unitPrice (stored for denormalization) */
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  total: number;
}
