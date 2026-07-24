import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { PrescriptionPrintConfigEntity } from './prescription_print_config.entity';

/**
 * Allowed field_key values:
 *   'header'     – clinic name, doctor info, address, ordre number
 *   'patientBar' – patient name + age band
 *   'diagnosis'  – DIAGNOSTIC section
 *   'notes'      – NOTES & OBSERVATIONS section
 *   'allergies'  – allergies field
 *   'qrCode'     – QR code block
 *   'signature'  – "Fait à…" + stamp boxes
 *   'footer'     – prescription number + validity line
 */
export type PrintFieldKey =
  | 'header'
  | 'patientBar'
  | 'diagnosis'
  | 'notes'
  | 'allergies'
  | 'qrCode'
  | 'signature'
  | 'footer';

export const ALL_PRINT_FIELDS: PrintFieldKey[] = [
  'header',
  'patientBar',
  'diagnosis',
  'notes',
  'allergies',
  'qrCode',
  'signature',
  'footer',
];

@Entity('prescription_print_config_field')
@Unique(['configId', 'fieldKey'])
export class PrescriptionPrintConfigFieldEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(
    () => PrescriptionPrintConfigEntity,
    (c) => c.fields,
    { onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'configId' })
  config: PrescriptionPrintConfigEntity;

  @Column()
  configId: string;

  @Column({ type: 'varchar', length: 64 })
  fieldKey: PrintFieldKey;

  @Column({ type: 'boolean', default: true })
  isVisible: boolean;
}
