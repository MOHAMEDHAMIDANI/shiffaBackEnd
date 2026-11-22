import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

export enum PharmacyDocType {
  PO = 'PO', // purchase order
  GR = 'GR', // goods receipt
  SALE = 'SALE',
  RET = 'RET', // customer return
  SRET = 'SRET', // supplier return
  DISP = 'DISP', // prescription dispense
  CLAIM = 'CLAIM', // Chifa bordereau
  INV = 'INV', // physical inventory
  CASH = 'CASH', // cash session
  DLV = 'DLV', // delivery
  REQ = 'REQ', // patient Rx request
  PSY = 'PSY', // controlled-drug register entry
}

/** Per-clinic, per-year document counters: PREFIX-YYYY-000001. */
@Entity('pharmacy_sequence')
@Unique('UQ_pharmacy_sequence', ['clinicId', 'docType', 'year'])
export class PharmacySequenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 10, name: 'doc_type' })
  docType: PharmacyDocType;

  @Column({ type: 'int' })
  year: number;

  @Column({ type: 'int', name: 'last_value', default: 0 })
  lastValue: number;
}
