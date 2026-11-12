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

  @Index()
  @Column({ type: 'text', nullable: true })
  dci: string;

  @Index()
  @Column({ type: 'text', nullable: true })
  nom_de_marque: string;

  @Column({ type: 'text', nullable: true })
  forme: string;

  @Column({ type: 'text', nullable: true })
  dosage: string;

  @Column({ type: 'text', nullable: true })
  conditionnement: string;

  @Column({ type: 'text', nullable: true })
  laboratoire: string;

  @Column({ type: 'text', nullable: true })
  pays: string;

  @Column({ type: 'text', nullable: true })
  liste_toxico: string;

  @Index()
  @Column({
    type: 'enum',
    enum: ['ACTIVE', 'NON_RENOUVELE', 'RETRAIT'],
    default: 'ACTIVE',
  })
  status: string;

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  // ── Pharmacy module (XpertPharm plan step 02) ─────────────
  // Psychotrope status is derived from `liste_toxico`.

  /** Barcode on the box (EAN-13 / GTIN-14) */
  @Index()
  @Column({ type: 'varchar', length: 14, nullable: true })
  gtin: string | null;

  /** N° de décision d'enregistrement */
  @Column({ type: 'varchar', length: 50, name: 'registration_number', nullable: true })
  registrationNumber: string | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'ppa_reference', nullable: true })
  ppaReference: string | null;

  /** CNAS reimbursement base price */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'tarif_reference', nullable: true })
  tarifReference: string | null;

  @Column({ type: 'boolean', name: 'is_reimbursable', default: false })
  isReimbursable: boolean;

  @Column({ type: 'smallint', name: 'reimbursement_rate', nullable: true })
  reimbursementRate: number | null;

  @Column({ type: 'varchar', length: 150, name: 'therapeutic_class', nullable: true })
  therapeuticClass: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
