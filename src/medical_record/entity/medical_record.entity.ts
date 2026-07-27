import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { security_level } from 'src/common/enum/all.enum';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  OneToMany,
} from 'typeorm';
import { DocumentRecordLinkEntity } from 'src/document_record_link/entity/document_record_link.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';

@Entity('medical_record')
export class MedicalRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true })
  userId: string;

  @ManyToOne(() => PatientEntity, { nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id', nullable: true })
  @Index()
  patientId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  /** The branch that created this record (nullable for legacy data) */
  @Column({ name: 'branch_id', nullable: true })
  @Index()
  branchId: string;

  /** Optional visit this record was created during */
  @ManyToOne(() => VisitEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'visit_id' })
  visit: VisitEntity;

  @Column({ name: 'visit_id', nullable: true })
  @Index()
  visitId: string;

  @Column({ type: 'varchar', length: 100 })
  recordType: string;

  @Column({ type: 'json', transformer: getEncryptionTransformer() })
  data: any;

  @Column({ type: 'uuid' })
  createdBy: string;

  @Column({ type: 'varchar', length: 50 })
  createdByType: string;

  @Column({
    type: 'enum',
    enum: security_level,
    default: security_level.PRIVATE,
    nullable: true,
  })
  securityLevel: security_level;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  lastUpdated: Date;
  @OneToMany(() => DocumentRecordLinkEntity, (link) => link.record)
  documentLinks: DocumentRecordLinkEntity[];
}
