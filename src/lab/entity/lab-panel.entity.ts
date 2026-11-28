import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A group of tests ordered together (NFS, bilan lipidique…). */
@Entity('lab_panel')
export class LabPanelEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 30, unique: true }) code: string;
  @Column({ name: 'name_fr', type: 'varchar', length: 160 }) nameFr: string;
  @Column({ name: 'name_en', type: 'varchar', length: 160, nullable: true }) nameEn: string | null;
  @Column({ name: 'name_ar', type: 'varchar', length: 160, nullable: true }) nameAr: string | null;
  @Column({ type: 'text', array: true, default: '{}' }) synonyms: string[];
  @Column({ type: 'varchar', length: 20 }) section: string;
  @Column({ name: 'test_codes', type: 'text', array: true }) testCodes: string[];
  @Column({ type: 'int', default: 0 }) sort: number;
  @Column({ type: 'boolean', default: true }) active: boolean;
}
