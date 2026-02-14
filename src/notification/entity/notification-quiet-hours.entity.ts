import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';

@Entity('notification_quiet_hours')
export class NotificationQuietHoursEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { unique: true })
  userId: string;

  @OneToOne(() => UserEntity)
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  @Column({ type: 'boolean', default: false })
  enabled: boolean;

  @Column({ type: 'time', default: '22:00' })
  startTime: string;

  @Column({ type: 'time', default: '07:00' })
  endTime: string;

  @Column({ type: 'varchar', length: 50, default: 'Africa/Algiers' })
  timezone: string;

  @Column({ type: 'timestamptz', nullable: true })
  dndUntil: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
