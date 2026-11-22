import { role_type } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('user')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100 })
  firstName: string;

  @Column({ type: 'varchar', length: 100 })
  lastName: string;

  @Column({ type: 'varchar', length: 20, unique: true, nullable: true })
  phoneNumber: string;

  @Column({ type: 'varchar', length: 255, unique: true, nullable: true })
  email: string;

  /**
   * Bcrypt hash of temporary OTP.
   * select: false — never returned by default in queries to avoid credential leakage.
   */
  @Column({ type: 'varchar', nullable: true, select: false })
  otp: string;

  @Index()
  @Column({ type: 'enum', enum: role_type, default: role_type.USER })
  role: role_type;

  @Column({ type: 'boolean', default: false })
  isPhoneVerified: boolean;

  @Column({ type: 'boolean', default: false })
  isEmailVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  verificationExpiresAt: Date;

  @Column({ type: 'text', nullable: true })
  profileImageUrl: string;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  lastLogin: Date;

  @Column({ type: 'double precision', nullable: true })
  longitude: number;

  @Column({ type: 'double precision', nullable: true })
  latitude: number;

  @Column({ type: 'varchar', length: 10, default: 'ar' })
  preferredLanguage: string; // ar, fr, en

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /**
   * One-time invitation token for account claiming.
   * select: false — never returned by default in queries to prevent account takeover.
   */
  @Column({ type: 'varchar', length: 100, nullable: true, select: false })
  invitationToken: string;

  @Column({ type: 'timestamptz', nullable: true })
  invitationExpiresAt: Date;

  /**
   * Bcrypt hash of the user's password.
   * select:false — never returned by any find() unless explicitly selected via addSelect().
   */
  @Column({ type: 'varchar', nullable: true, select: false })
  password: string | null;

  /**
   * Timestamp of when the password was first set.
   * Used as the hasPassword signal (passwordSetAt !== null).
   * Named explicitly to avoid naming-strategy inconsistencies.
   */
  @Column({ type: 'timestamptz', nullable: true, name: 'password_set_at' })
  passwordSetAt: Date | null;

  /**
   * Set by a platform admin: the account cannot sign in or refresh its
   * session anywhere. Separate from isActive, which clinics use for staff.
   */
  @Column({ type: 'timestamptz', nullable: true, name: 'suspended_at' })
  suspendedAt: Date | null;

  @Column({ type: 'text', nullable: true, name: 'suspension_reason' })
  suspensionReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
