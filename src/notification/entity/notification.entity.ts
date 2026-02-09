import { notification_category } from 'src/common/enum/all.enum';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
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

@Entity('notification')
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Index()
  @Column({ type: 'varchar', length: 50 })
  type: string; // e.g. APPOINTMENT, DOCUMENT, CHAT, SYSTEM

  @Column({ type: 'enum', default : notification_category.GENERAL_ALERT, enum: notification_category })
  category: notification_category;
  
  @Column({ type: 'text', nullable: true , transformer : getEncryptionTransformer() })
  title: string;

  @Column({ type: 'text', nullable: true , transformer : getEncryptionTransformer() })
  message: string;

  @Column({ type: 'json', nullable: true })
  data: any; // flexible payload (ids, status, links)

  @Index()
  @Column({ type: 'boolean', default: false })
  isRead: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}


