import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('billing_invoice_sequence')
@Index(['clinicId', 'year'], { unique: true })
export class InvoiceSequenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'int' })
  year: number;

  @Column({ type: 'int', name: 'last_seq', default: 0 })
  lastSeq: number;

  @Column({ type: 'varchar', length: 10, default: 'INV' })
  prefix: string;
}
