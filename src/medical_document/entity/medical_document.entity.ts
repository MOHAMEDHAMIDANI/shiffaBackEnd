import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { security_level, uploader_type } from 'src/common/enum/all.enum';
import {
  getEncryptionTransformer,
  getEncryptionArrayTransformer,
} from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';

@Entity('medical_document')
export class MedicalDocumentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ type: 'uuid' })
  uploaderId: string;

  @Column({ type: 'enum', enum: uploader_type })
  uploaderType: uploader_type;

  @Column({ type: 'varchar', length: 100 })
  documentType: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  title: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  fileUrl: string;

  @Column({
    type: 'text',
    unique: true,
    transformer: getEncryptionTransformer(),
  })
  fileHash: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  thumbnailUrl: string;

  @Column({ type: 'int' })
  fileSize: number;

  @Column({ type: 'varchar', length: 10 })
  fileExtension: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  description: string;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date;

  @Column({
    type: 'enum',
    enum: security_level,
    default: security_level.PRIVATE,
  })
  securityLevel: security_level;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'verified_by' })
  verifiedBy: UserEntity;

  @Column({ name: 'verified_by', nullable: true })
  verifiedById: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionArrayTransformer(),
  })
  tags: string[];

  @Column({ type: 'int', default: 1 })
  pages: number;

  @Column({ type: 'date' })
  documentDate: Date;

  @Column({ type: 'jsonb', nullable: true , transformer : getEncryptionTransformer()})
  encryptionMetadata: string;
}
