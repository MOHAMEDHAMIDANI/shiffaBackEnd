import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('medication_catalog')
export class MedicationCatalogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  genericName: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  dosageForms: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  strengths: string[];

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
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
