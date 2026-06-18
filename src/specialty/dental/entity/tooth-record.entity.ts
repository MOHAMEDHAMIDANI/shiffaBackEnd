import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * Per-tooth status and metadata record.
 * 
 * Each row represents the CURRENT state of a single tooth for a patient.
 * Historical changes are tracked via the `tooth_history` jsonb array,
 * which logs every status change with date, doctor, and notes.
 * 
 * Tooth numbering uses FDI notation:
 *   Adults: 11-18, 21-28, 31-38, 41-48
 *   Primary (baby): 51-55, 61-65, 71-75, 81-85
 */
@Entity('specialty_dental_tooth_record')
@Index(['patientId', 'toothNumber'], { unique: true })
@Index(['branchId', 'patientId'])
export class ToothRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  @Index()
  patientId: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  @Index()
  branchId: string;

  @Column({ type: 'uuid', name: 'recorded_by' })
  recordedBy: string;

  /** FDI notation tooth number */
  @Column({ type: 'int', name: 'tooth_number' })
  toothNumber: number;

  /** Whether this is a primary (baby) tooth */
  @Column({ type: 'boolean', default: false, name: 'is_primary_tooth' })
  isPrimaryTooth: boolean;

  /**
   * Current status of the tooth.
   * Values: healthy, cavity, filled, crowned, extracted, implant,
   *         root_canal, bridge, veneer, cracked, missing, impacted
   */
  @Column({ type: 'varchar', length: 30 })
  status: string;

  /** Severity/urgency: none, low, medium, high, urgent */
  @Column({ type: 'varchar', length: 20, default: 'none' })
  severity: string;

  /** Free-text notes for this tooth */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /**
   * Surface-level conditions.
   * Keys are surfaces (M, D, B, L, O, I), values are conditions (e.g. 'cavity', 'filled').
   */
  @Column({ type: 'jsonb', default: {} })
  surfaces: Record<string, string>;

  /**
   * History of all status changes for this tooth.
   * Array of: { date, previousStatus, newStatus, recordedBy, visitId?, notes? }
   */
  @Column({ type: 'jsonb', default: [] })
  history: Record<string, any>[];

  /** Optional link to the visit where this was last recorded */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
