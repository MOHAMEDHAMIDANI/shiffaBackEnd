import { ClinicEntity } from "src/clinic/entity/clinic.entity";
import { gender_type, role_type } from "src/common/enum/all.enum";
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";


@Entity('doctor')
@Index(['email'], { unique: true })
@Index(['phoneNumber'], { unique: true })
export class DoctorEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  fullName: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  @Index()
  email: string;

  @Column({ type: 'varchar', length: 20, unique: true })
  @Index()
  phoneNumber: string;

  @Column({ type: 'text', nullable: true })
  password: string;

  @Column({ type: 'varchar', length: 6, nullable: true })
  otp: string;

  @Column({ type: 'enum', enum: role_type, default: role_type.DOCTOR })
  role: role_type;

  @Column({ type: 'boolean', default: false })
  isPhoneVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  verificationExpiresAt: Date;

  @Column({ type: 'enum', enum: gender_type })
  gender: gender_type;

  @Column({ type: 'date', nullable: true })
  dateOfBirth: Date;

  @Column({ type: 'varchar', length: 100 })
  @Index()
  specialization: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  subSpecializations: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  languages: string[]; // ["Arabic", "French", "English"]

  @Column({ type: 'double precision', default: 0 })
  @Index()
  rating: number;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

  @Column({ type: 'boolean', default: false })
  isPremium: boolean;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date;

  @Column({ type: 'text', nullable: true })
  bio: string;

  @Column({ type: 'text', nullable: true })
  education: string; // JSON or text

  @Column({ type: 'text', nullable: true })
  certifications: string;

  @Column({ type: 'double precision', nullable: true })
  longitude: number;

  @Column({ type: 'double precision', nullable: true })
  latitude: number;

  @Column({ type: 'json', nullable: true })
  workingHours: any;

  @Column({ type: 'int', default: 30 })
  appointmentDuration: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  consultationFee: number;

  @Column({ type: 'boolean', default: true })
  isAvailable: boolean;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'primary_clinic_id' })
  primaryClinic: ClinicEntity;

  @Column({ name: 'primary_clinic_id', nullable: true })
  @Index()
  primaryClinicId: string;

  @Column({ type: 'int', nullable: true })
  yearsOfExperience: number;

  @Column({ type: 'text', nullable: true })
  profileImageUrl: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}