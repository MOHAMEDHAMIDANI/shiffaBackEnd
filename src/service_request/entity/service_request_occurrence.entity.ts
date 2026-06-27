import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { occurrence_status } from 'src/common/enum/all.enum';
import { ServiceRequestEntity } from './service_request.entity';
import { UserEntity } from 'src/user/entity/user.entity';

@Entity('service_request_occurrence')
@Index(['serviceRequestId', 'scheduledAt'])
@Index(['scheduledAt', 'status']) // For alert job efficient queries
export class ServiceRequestOccurrenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ServiceRequestEntity, (sr) => sr.occurrences, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'service_request_id' })
  serviceRequest: ServiceRequestEntity;

  @Index()
  @Column({ name: 'service_request_id', type: 'uuid' })
  serviceRequestId: string;

  @Column({ type: 'int', name: 'occurrence_index' })
  occurrenceIndex: number;

  @Index()
  @Column({ type: 'timestamptz', name: 'scheduled_at' })
  scheduledAt: Date;

  @Column({ type: 'timestamptz', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'completed_by_id' })
  completedBy: UserEntity;

  @Column({ type: 'uuid', name: 'completed_by_id', nullable: true })
  completedById: string | null;

  @Index()
  @Column({
    type: 'enum',
    enum: occurrence_status,
    default: occurrence_status.PENDING,
  })
  status: occurrence_status;

  @Column({ type: 'boolean', name: 'reminder_sent', default: false })
  reminderSent: boolean;

  @Column({ type: 'text', name: 'skip_reason', nullable: true })
  skipReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
