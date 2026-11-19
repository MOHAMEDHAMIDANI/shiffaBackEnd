import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Index,
  OneToOne,
  ManyToMany,
  JoinTable,
  OneToMany,
} from 'typeorm';

@Entity('doctor')
export class DoctorEntity {
  @Index()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => UserEntity, { onDelete: 'CASCADE', eager: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Index()
  @Column({ name: 'user_id' })
  userId: string;

  @Index()
  @Column({ type: 'varchar', length: 100 })
  specialization: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  subSpecializations: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  languages: string[];

  @Column({ type: 'double precision', default: 0 })
  rating: number;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

  @Index()
  @Column({ type: 'boolean', default: false })
  isPremium: boolean;

  @Index()
  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date;

  @Column({ type: 'text', nullable: true })
  bio: string;

  @Column({ type: 'text', nullable: true })
  education: string;

  @Column({ type: 'text', nullable: true })
  certifications: string;

  @Index()
  @Column({ type: 'boolean', default: true })
  isAvailable: boolean;

  @Column({ type: 'int', nullable: true })
  yearsOfExperience: number;

  @Column({ type: 'text', nullable: true })
  profileImageUrl: string;

  @OneToMany(
    () => DoctorBranchAssociationEntity,
    (association) => association.doctor,
  )
  associations: DoctorBranchAssociationEntity[];

  @OneToMany(
    () => DoctorAvailabilityEntity,
    (availability) => availability.doctor,
  )
  availabilities: DoctorAvailabilityEntity[];

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'primary_branch_id' })
  primaryBranch: ClinicBranchEntity;

  @Index()
  @Column({ name: 'primary_branch_id', nullable: true })
  primaryBranchId: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  ordreNumber: string | null;

  /**
   * Handwritten signature and stamp images printed on documents the doctor
   * signs electronically (radiology reports, letters, prescriptions).
   * Object keys in the private `medoc` bucket, never public URLs.
   */
  @Column({ type: 'varchar', length: 300, nullable: true, name: 'signature_image_key', select: false })
  signatureImageKey: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true, name: 'stamp_image_key', select: false })
  stampImageKey: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
