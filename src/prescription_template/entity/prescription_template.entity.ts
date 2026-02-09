import { medical_specialty, prescription_type } from 'src/common/enum/all.enum';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { PrescriptionTemplateItemEntity } from './prescription_template_item.entity';

@Entity('prescription_template')
export class PrescriptionTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  nameAr: string;

  @Index()
  @Column({
    type: 'enum',
    enum: medical_specialty,
    default: medical_specialty.GENERAL_MEDICINE,
  })
  specialty: medical_specialty;

  @Column({
    type: 'enum',
    enum: prescription_type,
    default: prescription_type.SIMPLE,
  })
  prescriptionType: prescription_type;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  description: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  diagnosis: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  diagnosisAr: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  notes: string;

  @Column({ type: 'int', nullable: true })
  defaultDurationDays: number;

  @Column({ type: 'boolean', default: true })
  isRenewable: boolean;

  @Column({ type: 'int', default: 0 })
  numberOfRenewals: number;

  @Column({ type: 'int', default: 90 })
  validityPeriodDays: number;

  @Column({ type: 'varchar', nullable: true, name: 'created_by_doctor_id' })
  createdByDoctorId: string;

  @Column({ type: 'varchar', nullable: true, name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'boolean', default: true })
  isGlobal: boolean;

  @Column({ type: 'boolean', default: false })
  isALD: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'int', default: 0 })
  usageCount: number;

  @OneToMany(() => PrescriptionTemplateItemEntity, (item) => item.template, {
    cascade: true,
  })
  items: PrescriptionTemplateItemEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
