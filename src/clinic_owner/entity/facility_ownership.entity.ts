import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Index,
  Unique,
} from 'typeorm';

/**
 * Unified ownership table.
 * Every owner of any facility type (clinic, hospital, pharmacy, lab, radiology)
 * gets one row here per facility they own.
 *
 * This replaces the fragmented pattern of clinic_owner + pharmacy + laboratory
 * as the canonical ownership lookup. The legacy tables are kept for backward
 * compatibility but this table is the source of truth going forward.
 */
@Entity('facility_ownership')
@Unique(['userId', 'clinicId'])
export class FacilityOwnershipEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'user_id' })
  userId: string;

  @Index()
  @Column({ name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE', eager: false })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE', eager: false })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;
}
