import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** One row per (user, portal, facility, tour): the tour was completed or dismissed. */
@Entity('onboarding_tour_progress')
@Index('uq_onboarding_tour_progress', ['userId', 'portal', 'facilityKey', 'tourId'], { unique: true })
export class OnboardingTourProgressEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** clinic | doctor | staff | pharmacy | radiology | lab | patient */
  @Column({ type: 'varchar', length: 20 })
  portal: string;

  /** Facility the progress belongs to ('' for user-level tours, e.g. patient). */
  @Column({ name: 'facility_key', type: 'varchar', length: 40, default: '' })
  facilityKey: string;

  @Column({ name: 'tour_id', type: 'varchar', length: 80 })
  tourId: string;

  /** COMPLETED | DISMISSED */
  @Column({ type: 'varchar', length: 12 })
  status: 'COMPLETED' | 'DISMISSED';

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

/** Per-user onboarding preferences. */
@Entity('onboarding_prefs')
export class OnboardingPrefsEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** Offer a page tour on the first visit of a page. */
  @Column({ name: 'auto_offer', type: 'boolean', default: true })
  autoOffer: boolean;

  /** Portals whose "Getting started" checklist the user closed for good. */
  @Column({ name: 'checklist_dismissed', type: 'jsonb', default: () => "'[]'" })
  checklistDismissed: string[];

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
