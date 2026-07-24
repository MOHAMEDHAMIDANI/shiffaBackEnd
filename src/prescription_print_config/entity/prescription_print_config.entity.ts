import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
  Unique,
} from 'typeorm';
import { PrescriptionPrintConfigFieldEntity } from './prescription_print_config_field.entity';

@Entity('prescription_print_config')
@Unique(['doctorId'])
export class PrescriptionPrintConfigEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar' })
  doctorId: string;

  @Column({ type: 'varchar', nullable: true })
  clinicId: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'varchar', nullable: true })
  primaryColor: string;

  @Column({ type: 'varchar', nullable: true })
  secondaryColor: string;

  @Column({ type: 'boolean', default: true })
  showLogo: boolean;

  @OneToMany(
    () => PrescriptionPrintConfigFieldEntity,
    (f) => f.config,
    { cascade: true, eager: true },
  )
  fields: PrescriptionPrintConfigFieldEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
