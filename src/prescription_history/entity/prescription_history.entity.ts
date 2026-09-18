import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';

@Entity('prescription_history')
export class PrescriptionHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PrescriptionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'prescription_id' })
  prescription: PrescriptionEntity;

  @Column({ name: 'prescription_id' })
  prescriptionId: string;

  @Column({ type: 'varchar', length: 50 })
  action: string;

  @Column({ type: 'varchar', length: 100 })
  performedBy: string;

  @Column({ type: 'varchar', length: 50 })
  performedByType: string;

  @Column({ type: 'json', nullable: true })
  changeDetails: any;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  notes: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  ipAddress: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  userAgent: string;

  @CreateDateColumn({ type: 'timestamptz' })
  timestamp: Date;
}
