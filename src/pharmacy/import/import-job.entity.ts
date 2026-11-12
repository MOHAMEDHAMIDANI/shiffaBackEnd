import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ImportType } from './import-presets';

export enum ImportJobStatus {
  UPLOADED = 'UPLOADED',
  VALIDATED = 'VALIDATED',
  IMPORTING = 'IMPORTING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export interface ImportRowIssue {
  row: number; // 1-based, as in the spreadsheet (header = row 1)
  field?: string;
  value?: unknown;
  message: string;
  level: 'error' | 'warning';
}

/**
 * One file import (plan step 17). The parsed rows are kept in the job so the
 * user can map → dry-run → commit without uploading again.
 */
@Entity('pharmacy_import_job')
@Index('IDX_pharmacy_import_job_clinic', ['clinicId', 'createdAt'])
export class ImportJobEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 20 })
  type: ImportType;

  @Column({ type: 'varchar', length: 255, name: 'file_name' })
  fileName: string;

  @Column({ type: 'varchar', length: 15, default: ImportJobStatus.UPLOADED })
  status: ImportJobStatus;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  headers: string[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  rows: Array<Record<string, unknown>>;

  @Column({ type: 'int', name: 'total_rows', default: 0 })
  totalRows: number;

  /** { targetField: sourceHeader } */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  mapping: Record<string, string>;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  options: Record<string, unknown>;

  /** Dry-run / commit summary: counts, issues (capped), review candidates. */
  @Column({ type: 'jsonb', nullable: true })
  result: Record<string, any> | null;

  @Column({ type: 'uuid', name: 'created_by_id', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', name: 'finished_at', nullable: true })
  finishedAt: Date | null;
}
