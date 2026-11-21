import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum AnnouncementAudience {
  ALL_USERS = 'ALL_USERS',
  PATIENTS = 'PATIENTS',
  OWNERS = 'OWNERS',
  FACILITY_TEAMS = 'FACILITY_TEAMS',
  FACILITY_TYPE = 'FACILITY_TYPE',
  FACILITY = 'FACILITY',
}

/** A message sent by platform admins to a group of users (in-app and/or email). */
@Entity('announcement')
@Index(['createdAt'])
export class AnnouncementEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'varchar', length: 20 })
  audience: AnnouncementAudience;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'facility_type',
    nullable: true,
  })
  facilityType: string | null;

  @Column({ type: 'uuid', name: 'clinic_id', nullable: true })
  clinicId: string | null;

  /** In-app path opened when the notification is clicked */
  @Column({ type: 'varchar', length: 300, nullable: true })
  link: string | null;

  @Column({ type: 'text', array: true, default: () => `'{IN_APP}'` })
  channels: string[];

  @Column({ type: 'varchar', length: 12, default: 'SENDING' })
  status: 'SENDING' | 'SENT' | 'FAILED';

  @Column({ type: 'int', name: 'recipient_count', default: 0 })
  recipientCount: number;

  @Column({ type: 'int', name: 'sent_count', default: 0 })
  sentCount: number;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @Column({ type: 'uuid', name: 'created_by_id', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'completed_at', nullable: true })
  completedAt: Date | null;
}
