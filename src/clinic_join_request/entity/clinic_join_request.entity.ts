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
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

export enum JoinRequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

@Entity('clinic_join_request')
@Index(['clinicId', 'doctorCode'])
@Index(['doctorId', 'status'])
@Index(['status', 'createdAt'])
export class ClinicJoinRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // The clinic sending the request
  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  // Selected branch IDs for this request
  @Column({ type: 'uuid', array: true })
  branchIds: string[];

  // Doctor identifier (email or phone) - used to find/match doctor
  @Index()
  @Column({ type: 'varchar', length: 255 })
  doctorCode: string;

  // Resolved doctor (nullable until doctor is found/matched)
  @ManyToOne(() => DoctorEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id', nullable: true })
  doctorId: string;

  // Request status
  @Column({
    type: 'enum',
    enum: JoinRequestStatus,
    default: JoinRequestStatus.PENDING,
  })
  status: JoinRequestStatus;

  // Optional message from clinic owner to doctor
  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  message: string;

  // Proposed consultation fee for this clinic
  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  proposedFee: number;

  // Proposed association type
  @Column({
    type: 'enum',
    enum: ['PRIMARY', 'PART_TIME', 'VISITING', 'CONTRACT'],
    default: 'PART_TIME',
  })
  proposedAssociationType: string;

  // Who created this request (clinic owner's user id)
  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'requested_by' })
  requestedBy: UserEntity;

  @Column({ name: 'requested_by' })
  requestedById: string;

  // When the doctor responded
  @Column({ type: 'timestamptz', nullable: true })
  respondedAt: Date;

  // Rejection reason (if rejected)
  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  rejectionReason: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
