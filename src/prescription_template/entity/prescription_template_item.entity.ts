import { dosage_form } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PrescriptionTemplateEntity } from './prescription_template.entity';

@Entity('prescription_template_item')
export class PrescriptionTemplateItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PrescriptionTemplateEntity, (template) => template.items, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'template_id' })
  template: PrescriptionTemplateEntity;

  @Column({ name: 'template_id' })
  templateId: string;

  @Column({ type: 'uuid', nullable: true, name: 'medication_id' })
  medicationId: string;

  @Column({ type: 'varchar', length: 255 })
  medicationName: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  medicationNameAr: string;

  @Column({
    type: 'enum',
    enum: dosage_form,
    nullable: true,
  })
  dosageForm: dosage_form;

  @Column({ type: 'varchar', length: 100 })
  dosage: string;

  @Column({ type: 'varchar', length: 100 })
  strength: string;

  @Column({ type: 'varchar', length: 200 })
  posology: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  posologyAr: string;

  @Column({ type: 'varchar', length: 100 })
  route: string;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  qsp: string;

  @Column({ type: 'int', nullable: true })
  durationDays: number;

  @Column({ type: 'text', nullable: true })
  instructions: string;

  @Column({ type: 'text', nullable: true })
  instructionsAr: string;

  @Column({ type: 'boolean', default: false })
  isGenericAllowed: boolean;

  @Column({ type: 'int', default: 1 })
  sequenceNumber: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
