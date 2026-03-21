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

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
