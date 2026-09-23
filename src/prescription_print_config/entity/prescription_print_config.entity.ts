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

  /** CDN URL of the uploaded clinic/doctor logo. Null = use clinic.logoImageUrl. */
  @Column({ type: 'varchar', nullable: true })
  logoUrl: string;

  /**
   * Font family for document body text.
   * Allowed values: 'Helvetica' | 'Times-Roman' | 'Courier'
   */
  @Column({ type: 'varchar', nullable: true })
  fontFamily: string;

  /**
   * Logo placement in the header.
   * Allowed values: 'logo-right' (default) | 'logo-left' | 'logo-center' | 'no-logo'
   */
  @Column({ type: 'varchar', nullable: true })
  headerLayout: string;

  /** Optional custom footer line (max 200 chars). Rendered below the standard reference/timestamp. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  footerText: string;

  /**
   * Optional full-page letterhead background image URL.
   * Rendered at 15% opacity BEFORE all drawn content — purely decorative.
   */
  @Column({ type: 'varchar', nullable: true })
  letterheadImageUrl: string;

  /** Top margin offset in mm (for pre-printed stationery header clearance). */
  @Column({ type: 'int', nullable: true, default: 0 })
  headerMarginTop: number;

  /** Bottom margin offset in mm (for pre-printed stationery footer clearance). */
  @Column({ type: 'int', nullable: true, default: 0 })
  footerMarginBottom: number;

  @OneToMany(() => PrescriptionPrintConfigFieldEntity, (f) => f.config, {
    cascade: true,
    eager: true,
  })
  fields: PrescriptionPrintConfigFieldEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
