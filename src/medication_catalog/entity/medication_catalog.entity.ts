import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { dosage_form } from 'src/common/enum/all.enum';

@Entity('medication_catalog')
export class MedicationCatalogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  nameAr: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  genericName: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  dciName: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  dciNameAr: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  dosageForms: string[];

  @Column({
    type: 'enum',
    enum: dosage_form,
    nullable: true,
  })
  primaryDosageForm: dosage_form;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  strengths: string[];

  @Column({ type: 'varchar', length: 100, nullable: true })
  primaryStrength: string;

  @Index()
  @Column({ type: 'varchar', length: 200, nullable: true })
  manufacturer: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Index()
  @Column({ type: 'varchar', length: 100, nullable: true })
  therapeuticClass: string;

  @Index()
  @Column({ type: 'varchar', length: 50, nullable: true })
  atcCode: string;

  @Index()
  @Column({ type: 'varchar', length: 50, nullable: true })
  nomenclatureCode: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  ppaPrice: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  tarifReference: number;

  @Column({ type: 'boolean', default: false })
  isReimbursable: boolean;

  @Column({ type: 'int', default: 0 })
  reimbursementRate: number;

  @Column({ type: 'boolean', default: false })
  isLocallyManufactured: boolean;

  @Column({ type: 'boolean', default: false })
  isPsychotropic: boolean;

  @Column({ type: 'int', nullable: true })
  minAge: number;

  @Column({ type: 'boolean', default: false })
  isContraindicatedPregnancy: boolean;

  @Column({ type: 'varchar', length: 100, nullable: true })
  defaultRoute: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  defaultPosology: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  defaultUnit: string;

  @Index()
  @Column({ type: 'boolean', default: false })
  ald: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  ald_reason: string;

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
