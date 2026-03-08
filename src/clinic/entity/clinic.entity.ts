
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { clinic_type } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  OneToMany,
  ManyToOne,
  JoinColumn,
} from 'typeorm';

@Entity('clinic')
export class ClinicEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicOwnerEntity, owner => owner.clinics, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id' })
  owner: ClinicOwnerEntity;

  @Column({ name: 'owner_id' })
  ownerId: string;

  @OneToMany(() => ClinicBranchEntity, branch => branch.clinic)
  branches: ClinicBranchEntity[];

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

  @Column({ type: 'varchar', length: 50, default: 'FREE' })
  subscriptionPlan: string;

  @Column({ type: 'varchar', length: 50, default: 'ACTIVE' })
  status: string;

  @Column({ type: 'json', nullable: true })
  documents: any;

  @Column({ type: 'varchar', length: 100, unique: true })
  subdomain: string;

  @Column({ type: 'boolean', default: true })
  documentUploadEnabled: boolean;

  @Column({ type: 'text', nullable: true })
  logoImageUrl: string;

  @Column({ type: 'text', nullable: true })
  bannerImageUrl: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  services: string[];

  @Column({ type: 'jsonb', nullable: true })
  services_data: any[];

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
}