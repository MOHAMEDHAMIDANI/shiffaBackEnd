import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index, ManyToOne, JoinColumn } from 'typeorm';


@Entity('medical_record')
export class MedicalRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  @Index()
  userId: string;

  @Column({ type: 'varchar', length: 100 })
  @Index()
  recordType: string;

  @Column({ type: 'json' })
  data: any;

  @Column({ type: 'uuid' })
  @Index()
  createdBy: string;

  @Column({ type: 'varchar', length: 50 })
  createdByType: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  lastUpdated: Date;
}