import {
  dosage_form,
  prescription_status,
  quantity_unit,
} from 'src/common/enum/all.enum';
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

  @ManyToOne(() => PrescriptionEntity, (prescription) => prescription.items, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'prescription_id' })
  prescription: PrescriptionEntity;

  @Column({ name: 'prescription_id' })
  prescriptionId: string;

  @Column({ type: 'uuid', nullable: true, name: 'medication_id' })
  medicationId: string;

  @Column({
    type: 'text',
    transformer: getEncryptionTransformer(),
  })
  medicationName: string;

  @Column({
    type: 'text',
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
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  medicationForm: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  dci: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  dosage: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  frequency: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  route: string;

  @Column({ type: 'int', nullable: true })
  quantity: number;

  @Column({ type: 'varchar', length: 50, nullable: true })
  unit: string;

  @Column({
    type: 'enum',
    enum: quantity_unit,
    default: quantity_unit.BOITE,
  })
  quantityUnit: quantity_unit;

  @Column({ type: 'varchar', length: 100, nullable: true })
  qsp: string;

  @Column({ type: 'int', nullable: true })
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

  @Column({ type: 'boolean', default: false })
  isDispensed: boolean;

  @Column({ type: 'int', default: 0 })
  dispensedQty: number;

  @Column({ type: 'timestamptz', nullable: true })
  dispensedAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
