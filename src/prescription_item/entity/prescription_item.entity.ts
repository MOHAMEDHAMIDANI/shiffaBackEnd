import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { Entity, PrimaryGeneratedColumn, Column, UpdateDateColumn, CreateDateColumn, Index, JoinColumn, ManyToOne } from 'typeorm';

@Entity('prescription_item')
export class PrescriptionItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PrescriptionEntity, prescription => prescription.items)
  @JoinColumn({ name: 'prescription_id' })
  prescription: PrescriptionEntity;

  @Column({ name: 'prescription_id' })
  @Index()
  prescriptionId: string;

  @Column({ type: 'varchar', length: 255 })
  medicationName: string;

  @Column({ type: 'varchar', length: 100 })
  dosage: string;

  @Column({ type: 'varchar', length: 100 })
  frequency: string;

  @Column({ type: 'varchar', length: 100 })
  route: string;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Column({ type: 'int' })
  durationDays: number;

  @Column({ type: 'text', nullable: true })
  instructions: string;

  @Column({ type: 'boolean', default: false })
  isGenericAllowed: boolean;

  @Column({ type: 'boolean', default: false })
  isPriorityMedication: boolean;

  @Column({ type: 'text', nullable: true })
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
