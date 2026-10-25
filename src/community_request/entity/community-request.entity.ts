import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  community_request_category,
  community_request_urgency,
  community_request_status,
} from 'src/common/enum/all.enum';

@Entity('community_request')
export class CommunityRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'requester_id' })
  requester: UserEntity;

  @Column()
  requester_id: string;

  @Index()
  @Column({ type: 'enum', enum: community_request_category })
  category: community_request_category;

  @Index()
  @Column({
    type: 'enum',
    enum: community_request_urgency,
    default: community_request_urgency.NORMAL,
  })
  urgency: community_request_urgency;

  @Index()
  @Column({
    type: 'enum',
    enum: community_request_status,
    default: community_request_status.ACTIVE,
  })
  status: community_request_status;

  @Column()
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  // Geo
  @Index()
  @Column({ type: 'double precision', nullable: true })
  latitude: number | null;

  @Index()
  @Column({ type: 'double precision', nullable: true })
  longitude: number | null;

  @Column({ nullable: true })
  locationLabel: string; // "CHU Oran", "Hai Seddikia"

  @Index()
  @Column({ type: 'varchar', nullable: true })
  wilaya: string;

  // Category-specific metadata
  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  /**
   * Storage object keys (not URLs) for uploaded photos.
   * Max 4. Not allowed for BLOOD_DONATION.
   * Deleted when the request is resolved (FULFILLED/CANCELLED/CLOSED/EXPIRED).
   */
  @Column({ type: 'jsonb', default: [] })
  photos: string[];

  @Column({ type: 'int', default: 0 })
  responseCount: number;

  @Column({ type: 'int', nullable: true })
  peopleNeeded: number;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
