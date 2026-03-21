import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('doctor_medication')
export class DoctorMedicationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  doctorId: string;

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

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
