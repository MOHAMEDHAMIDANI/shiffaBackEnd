import { blood_type, gender_type } from 'src/common/enum/all.enum';
import {
  getEncryptionTransformer,
  getEncryptionArrayTransformer,
} from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { PatientClinicEntity } from './patient-clinic.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  OneToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { PatientDoctorEntity } from './patient-doctor.entity';

@Entity('patient')
export class PatientEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true, unique: true })
  userId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', nullable: true })
  @Index()
  branchId: string;

  /** All branches this patient is associated with */
  @OneToMany(() => PatientClinicEntity, (pc) => pc.patient)
  patientClinics: PatientClinicEntity[];

  /** All doctors this patient is associated with */
  @OneToMany(() => PatientDoctorEntity, (pd) => pd.patient)
  patientDoctors: PatientDoctorEntity[];

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  firstName: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  lastName: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  phoneNumber: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  civilId: string;

  @Column({ type: 'boolean', default: false })
  @Index()
  requiresFullRegistration: boolean;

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

  @Column({
    type: 'text',
    transformer: getEncryptionArrayTransformer(),
    nullable: true,
  })
  allergies: string[];

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionArrayTransformer(),
  })
  chronicConditions: string[];

  @Column({ type: 'double precision', nullable: true })
  longitude: number;

  @Column({ type: 'double precision', nullable: true })
  latitude: number;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  wilaya: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  address: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  emergencyContactName: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  emergencyContactPhone: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  emergencyContactRelation: string;

  @Column({ type: 'boolean', default: false })
  documentConsent: boolean;

  /** Timestamp when the patient accepted the terms of use */
  @Column({ type: 'timestamptz', nullable: true })
  termsAcceptedAt: Date;

  /**
   * The date when the patient's data consent period expires.
   * Set to 5 years after initial acceptance. Upon expiry, the patient
   * will be asked to renew consent. If renewed, extended by 5 years each cycle.
   */
  @Column({ type: 'timestamptz', nullable: true })
  dataConsentExpiresAt: Date;

  @Column({ type: 'boolean', default: false })
  @Index()
  isArchived: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
