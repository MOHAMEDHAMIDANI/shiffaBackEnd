import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ClinicSubscriptionEntity } from 'src/subscription/entity/clinic_subscription.entity';
import {
  clinic_type,
  ClinicMode,
  FacilityType,
} from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
  OneToMany,
  ManyToOne,
  JoinColumn,
  OneToOne,
} from 'typeorm';

@Entity('clinic')
export class ClinicEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicOwnerEntity, (owner) => owner.clinics, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  @JoinColumn({ name: 'owner_id' })
  owner: ClinicOwnerEntity | null;

  @Column({ name: 'owner_id', nullable: true, type: 'uuid' })
  ownerId: string | null;

  @OneToMany(() => ClinicBranchEntity, (branch) => branch.clinic)
  branches: ClinicBranchEntity[];

  @OneToOne(() => ClinicSubscriptionEntity, (sub) => sub.clinic)
  subscription: ClinicSubscriptionEntity;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'boolean', default: false })
  isPhoneVerified: boolean;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date;

  @Index()
  @Column({ type: 'enum', enum: clinic_type, default: clinic_type.GENERAL })
  type: clinic_type;

  // Clinic mode: FULL (multi-doctor, multi-branch) or SOLO (independent practitioner)
  @Index()
  @Column({ type: 'enum', enum: ClinicMode, default: ClinicMode.FULL })
  mode: ClinicMode;

  // Solo mode: nullable - linked doctor user id
  @Column({ type: 'uuid', name: 'solo_doctor_user_id', nullable: true })
  soloDoctorUserId: string | null;

  @Column({ type: 'varchar', length: 50, default: 'ACTIVE' })
  status: string;

  @Column({ type: 'json', nullable: true })
  documents: any;

  @Column({ type: 'varchar', length: 100, unique: true })
  subdomain: string;

  @Column({ type: 'boolean', default: true })
  documentUploadEnabled: boolean;

  // Clinic-level branding (fallback for all branches)
  @Column({ type: 'text', nullable: true })
  logoImageUrl: string | null;

  @Column({ type: 'text', nullable: true })
  bannerImageUrl: string | null;

  /**
   * Facility stamp (cachet de l'établissement), private storage key. Printed
   * on prescriptions next to the doctor's signature. Internal facilities use
   * their parent's stamp. Never selected by default.
   */
  @Column({ type: 'varchar', length: 300, name: 'stamp_image_key', nullable: true, select: false })
  stampImageKey: string | null;

  @Column({ type: 'jsonb', nullable: true })
  faqs: any[];

  @Column({ type: 'text', nullable: true })
  biography: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'int', default: 1 })
  maxBranches: number;

  /**
   * The type of business this facility represents.
   * Controls which menus, features, and staff roles are available.
   * Defaults to CLINIC for all existing facilities.
   */
  @Index()
  @Column({
    type: 'enum',
    enum: FacilityType,
    default: FacilityType.CLINIC,
    name: 'facility_type',
  })
  facilityType: FacilityType;

  /**
   * Generic JSONB config bag for facility-specific settings.
   * Examples:
   *  - RADIOLOGY: { dicomAeTitle, dicomHost, dicomPort }
   *  - LABORATORY: { accreditationNumber, supportedTests }
   *  - PHARMACY: { licenseNumber }
   */
  @Column({ type: 'jsonb', nullable: true, name: 'facility_config' })
  facilityConfig: Record<string, any> | null;

  /**
   * Facility hierarchy — if set, this facility is an internal department
   * of the parent facility (e.g., hospital → internal radiology wing).
   * If null, this is a standalone facility.
   */
  @Index()
  @Column({ type: 'uuid', name: 'parent_clinic_id', nullable: true })
  parentClinicId: string | null;

  @ManyToOne(() => ClinicEntity, (c) => c.childFacilities, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'parent_clinic_id' })
  parentClinic: ClinicEntity | null;

  /** All internal departments/wings that belong to this facility. */
  @OneToMany(() => ClinicEntity, (c) => c.parentClinic)
  childFacilities: ClinicEntity[];

  /**
   * Which specific branch of the parent facility this department belongs to.
   * E.g. Hospital → Branch A has an internal lab, Branch B does not.
   * Null means it is clinic-wide (no specific branch association).
   */
  @Index()
  @Column({ type: 'uuid', name: 'parent_branch_id', nullable: true })
  parentBranchId: string | null;

  @ManyToOne(() => ClinicBranchEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'parent_branch_id' })
  parentBranch: ClinicBranchEntity | null;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt: Date | null; 

  /** Closed (archived) facility: hidden everywhere, history kept, can be reopened for 90 days. */
  @Column({ type: 'timestamptz', name: 'closed_at', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'uuid', name: 'closed_by', nullable: true })
  closedBy: string | null;

  @Column({ type: 'varchar', length: 300, name: 'close_reason', nullable: true })
  closeReason: string | null;
}
