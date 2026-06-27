import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * Endodontic (root canal) treatment log.
 *
 * Records the full details of root canal procedures:
 * number of roots/canals, working lengths, file sizes used,
 * obturation technique, pulp vitality test results,
 * and post-treatment follow-up scheduling.
 */
@Entity('specialty_dental_endo_treatment')
@Index(['branchId', 'patientId'])
export class EndoTreatmentEntity {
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

  /** Optional link to the visit */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  /** FDI tooth number being treated */
  @Column({ type: 'int', name: 'tooth_number' })
  toothNumber: number;

  /** Diagnosis: irreversible_pulpitis, necrosis, periapical_abscess, retreatment, etc. */
  @Column({ type: 'varchar', length: 50 })
  diagnosis: string;

  /** Number of roots found */
  @Column({ type: 'int', name: 'root_count', nullable: true })
  rootCount: number | null;

  /** Number of canals treated */
  @Column({ type: 'int', name: 'canal_count', nullable: true })
  canalCount: number | null;

  /**
   * Working lengths per canal.
   * { "MB": 21.5, "DB": 20.0, "P": 22.0 }
   */
  @Column({ type: 'jsonb', nullable: true, name: 'working_lengths' })
  workingLengths: Record<string, number> | null;

  /**
   * File sizes used per canal.
   * { "MB": ["#15", "#20", "#25", "#30"], "DB": ["#15", "#20"] }
   */
  @Column({ type: 'jsonb', nullable: true, name: 'file_sizes' })
  fileSizes: Record<string, string[]> | null;

  /** Obturation technique: lateral_condensation, warm_vertical, single_cone, etc. */
  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'obturation_technique',
  })
  obturationTechnique: string | null;

  /** Obturation material: gutta_percha, bioceramic, etc. */
  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'obturation_material',
  })
  obturationMaterial: string | null;

  /** Pulp vitality test result: vital, non_vital, inconclusive */
  @Column({
    type: 'varchar',
    length: 20,
    nullable: true,
    name: 'pulp_vitality',
  })
  pulpVitality: string | null;

  /** Irrigation solution used */
  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'irrigation_solution',
  })
  irrigationSolution: string | null;

  /** Status: initiated, in_progress, completed, failed */
  @Column({ type: 'varchar', length: 20, default: 'initiated' })
  status: string;

  /** Treatment sessions (for multi-visit root canals) */
  @Column({ type: 'int', default: 1, name: 'session_number' })
  sessionNumber: number;

  @Column({ type: 'int', nullable: true, name: 'total_sessions' })
  totalSessions: number | null;

  /** Date of next follow-up */
  @Column({ type: 'date', nullable: true, name: 'followup_date' })
  followupDate: Date | null;

  /** Clinical notes */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
