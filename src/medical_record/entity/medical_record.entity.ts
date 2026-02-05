import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';

@Entity('medical_record')
export class MedicalRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ type: 'varchar', length: 100 })
  recordType: string;

  @Column({ type: 'json' ,transformer : getEncryptionTransformer() })
  data: any;

  @Column({ type: 'uuid' })
  createdBy: string;

  @Column({ type: 'varchar', length: 50 })
  createdByType: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  lastUpdated: Date;
}
