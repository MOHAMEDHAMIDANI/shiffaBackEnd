import { blood_type, gender_type } from 'src/common/enum/all.enum';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('patient')
export class PatientEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', unique: true })
  userId: string;

  @Index()
  @Column({ type: 'date', nullable: true })
  dateOfBirth: Date;

  @Index()
  @Column({ type: 'enum', enum: gender_type, nullable: true })
  gender: gender_type;

  @Column({ type: 'enum', enum: blood_type, nullable: true })
  bloodType: blood_type;

  @Column({ type: 'double precision', nullable: true })
  height: number;

  @Column({ type: 'double precision', nullable: true })
  weight: number;

  @Column({ type: 'text', transformer: getEncryptionTransformer(), array: true, default: () => "'{}'", nullable: true })
  allergies: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'", nullable: true , transformer : getEncryptionTransformer()})
  chronicConditions: string[];

  @Column({ type: 'double precision', nullable: true })
  longitude: number;

  @Column({ type: 'double precision', nullable: true })
  latitude: number;

  @Column({ type: 'text', nullable: true , transformer : getEncryptionTransformer()})
  address: string;

  @Column({ type: 'varchar', length: 20, nullable: true , transformer : getEncryptionTransformer()})
  emergencyContactName: string;

  @Column({ type: 'varchar', length: 20, nullable: true , transformer : getEncryptionTransformer()})
  emergencyContactPhone: string;

  @Column({ type: 'varchar', length: 50, nullable: true , transformer : getEncryptionTransformer()})
  emergencyContactRelation: string;

  @Column({ type: 'boolean', default: false })
  documentConsent: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
