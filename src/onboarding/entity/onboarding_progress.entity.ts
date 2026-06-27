import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { OnboardingTrack } from 'src/common/enum/all.enum';

@Entity('onboarding_progress')
@Index(['userId'], { unique: true })
export class OnboardingProgressEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'user_id', unique: true })
  userId: string;

  /** The clinic this onboarding belongs to (null until clinic is created) */
  @Column({ type: 'uuid', name: 'clinic_id', nullable: true })
  clinicId: string | null;

  @Column({ type: 'enum', enum: OnboardingTrack })
  track: OnboardingTrack;

  @Column({ type: 'simple-array', name: 'completed_steps', nullable: true })
  completedSteps: string[];

  @Column({ type: 'varchar', name: 'current_step', nullable: true })
  currentStep: string | null;

  @Column({ type: 'boolean', name: 'is_complete', default: false })
  isComplete: boolean;

  @Column({ type: 'boolean', name: 'is_skipped', default: false })
  isSkipped: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'started_at' })
  startedAt: Date;

  @Column({ type: 'timestamptz', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
