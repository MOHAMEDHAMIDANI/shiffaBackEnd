import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * Periodontal charting session.
 *
 * Records 6-point pocket depth measurements per tooth,
 * bleeding on probing, mobility scores, and furcation grades.
 * Each row is ONE charting session (a snapshot in time).
 */
@Entity('specialty_dental_perio_chart')
@Index(['branchId', 'patientId'])
export class PerioChartEntity {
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

  /** Optional link to visit */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  /**
   * Pocket depth measurements — object keyed by tooth number.
   * Each tooth has 6 measurement points (MB, B, DB, ML, L, DL):
   * {
   *   "11": { "buccal": [3, 2, 3], "lingual": [2, 2, 3] },
   *   "12": { "buccal": [2, 2, 2], "lingual": [2, 2, 2] },
   *   ...
   * }
   */
  @Column({ type: 'jsonb', name: 'pocket_depths' })
  pocketDepths: Record<string, any>;

  /**
   * Bleeding on probing — same structure as pocket depths but boolean arrays.
   * {
   *   "11": { "buccal": [true, false, true], "lingual": [false, false, false] },
   *   ...
   * }
   */
  @Column({ type: 'jsonb', name: 'bleeding_on_probing', nullable: true })
  bleedingOnProbing: Record<string, any> | null;

  /**
   * Mobility scores per tooth.
   * { "11": 0, "12": 1, "46": 2 }
   * Scale: 0 = none, 1 = slight, 2 = moderate, 3 = severe
   */
  @Column({ type: 'jsonb', nullable: true })
  mobility: Record<string, number> | null;

  /**
   * Furcation involvement per tooth (only multi-rooted teeth).
   * { "16": 1, "36": 2 }
   * Scale: 0 = none, 1 = Grade I, 2 = Grade II, 3 = Grade III
   */
  @Column({ type: 'jsonb', nullable: true })
  furcation: Record<string, number> | null;

  /**
   * Gingival margin per site (mm), same shape as pocket depths:
   * positive = recession below the CEJ, negative = margin above it.
   * { "11": { "buccal": [0, 2, 1], "lingual": [0, 0, 0] } }
   */
  @Column({ type: 'jsonb', nullable: true })
  recession: Record<string, any> | null;

  /** Clinical notes for this charting session */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
