import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity('medication_catalog')
@Index(['name'], { unique: true })
export class MedicationCatalogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  @Index()
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  @Index()
  genericName: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  dosageForms: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  strengths: string[];

  @Column({ type: 'varchar', length: 200, nullable: true })
  manufacturer: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  @Index()
  therapeuticClass: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  atcCode: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
