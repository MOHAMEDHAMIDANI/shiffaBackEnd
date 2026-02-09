import { dosage_form } from 'src/common/enum/all.enum';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
  CreateDateColumn,
  JoinColumn,
  ManyToOne,
} from 'typeorm';

@Entity('prescription_item')
export class PrescriptionItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PrescriptionEntity, (prescription) => prescription.items)
  @JoinColumn({ name: 'prescription_id' })
  prescription: PrescriptionEntity;

  @Column({ name: 'prescription_id' })
  prescriptionId: string;

  @Column({ type: 'uuid', nullable: true, name: 'medication_id' })
  medicationId: string;

  @Column({
    type: 'varchar',
    length: 255,
    transformer: getEncryptionTransformer(),
  })
  medicationName: string;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  medicationNameAr: string;

  @Column({
    type: 'enum',
    enum: dosage_form,
    nullable: true,
  })
  dosageForm: dosage_form;

  @Column({
    type: 'varchar',
    length: 100,
    transformer: getEncryptionTransformer(),
  })
  dosage: string;

  @Column({
    type: 'varchar',
    length: 100,
    transformer: getEncryptionTransformer(),
  })
  frequency: string;

  @Column({
    type: 'varchar',
    length: 100,
    transformer: getEncryptionTransformer(),
  })
  route: string;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  qsp: string;

  @Column({ type: 'int' })
  durationDays: number;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  instructions: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  instructionsAr: string;

  @Column({ type: 'boolean', default: false })
  isGenericAllowed: boolean;

  @Column({ type: 'boolean', default: false })
  isPriorityMedication: boolean;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  warnings: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  unitPrice: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  totalPrice: number;

  @Column({ type: 'int', default: 1 })
  sequenceNumber: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
