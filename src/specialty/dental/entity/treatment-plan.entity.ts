import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * Multi-session treatment plan for a dental patient.
 *
 * A plan contains multiple procedures spread across visits,
 * with cost estimates, insurance splits, completion tracking,
 * and digital patient consent.
 */
@Entity('specialty_dental_treatment_plan')
@Index(['branchId', 'patientId'])
export class TreatmentPlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  @Index()
  patientId: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  @Index()
  branchId: string;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  /** Human-readable plan name */
  @Column({ type: 'varchar', length: 200 })
  title: string;

  /** Plan description / clinical rationale */
  @Column({ type: 'text', nullable: true })
  description: string | null;

  /** Status: draft, proposed, approved, in_progress, completed, cancelled */
  @Column({ type: 'varchar', length: 30, default: 'draft' })
  status: string;

  /** Priority: routine, urgent, cosmetic */
  @Column({ type: 'varchar', length: 20, default: 'routine' })
  priority: string;

  /**
   * Planned procedures — each item has:
   * {
   *   id, toothNumber?, procedureName, description, estimatedCost,
   *   insuranceCoverage?, sequenceOrder, estimatedDate?, status (pending/completed/skipped),
   *   completedAt?, completedBy?, visitId?, notes?
   * }
   */
  @Column({ type: 'jsonb', default: [] })
  procedures: Record<string, any>[];

  /** Total estimated cost (sum of all procedures) */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    name: 'total_estimated_cost',
  })
  totalEstimatedCost: number;

  /** Insurance coverage estimate */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    name: 'insurance_coverage',
  })
  insuranceCoverage: number;

  /** Patient out-of-pocket estimate */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    name: 'patient_cost',
  })
  patientCost: number;

  /** Completion percentage (0-100) */
  @Column({ type: 'int', default: 0, name: 'completion_pct' })
  completionPct: number;

  /** Digital consent: has the patient approved this plan? */
  @Column({ type: 'boolean', default: false, name: 'patient_consented' })
  patientConsented: boolean;

  /** Timestamp of patient consent */
  @Column({ type: 'timestamptz', nullable: true, name: 'consented_at' })
  consentedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
