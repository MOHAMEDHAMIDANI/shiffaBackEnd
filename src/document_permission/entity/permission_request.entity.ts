import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { permission_type } from 'src/common/enum/all.enum';

@Entity('permission_request')
@Index(['status', 'requestedAt'])
@Index(['requestedBy', 'status'])
export class PermissionRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', array: true })
  documentIds: string[];

  @Column({ type: 'uuid' })
  requestedBy: string;

  @Column({ type: 'uuid' })
  granteeId: string;

  @Column({ type: 'enum', enum: ['USER', 'DOCTOR', 'CLINIC', 'LAB', 'SYSTEM'] })
  granteeType: 'USER' | 'DOCTOR' | 'CLINIC' | 'LAB' | 'SYSTEM';

  @Column({ type: 'uuid', nullable: true })
  patientId: string;

  @Column({ type: 'enum', enum: permission_type })
  requestedPermission: permission_type;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'text', nullable: true })
  clinicalJustification: string;

  @Column({ type: 'enum', enum: ['URGENT', 'NORMAL', 'LOW'], default: 'NORMAL' })
  priority: 'URGENT' | 'NORMAL' | 'LOW';

  @Column({ type: 'timestamptz', nullable: true })
  requestedExpiryDate: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  requestedAt: Date;

  @Column({
    type: 'enum',
    enum: ['PENDING', 'APPROVED', 'DENIED', 'CANCELLED', 'EXPIRED'],
    default: 'PENDING',
  })
  status: 'PENDING' | 'APPROVED' | 'DENIED' | 'CANCELLED' | 'EXPIRED';

  @Column({ type: 'uuid', nullable: true })
  respondedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  respondedAt: Date;

  @Column({ type: 'text', nullable: true })
  responseNote: string;

  @Column({ type: 'uuid', array: true, nullable: true })
  approvalChain: string[];

  @Column({ type: 'integer', default: 1 })
  requiredApprovals: number;

  @Column({ type: 'integer', default: 0 })
  currentApprovals: number;

  @Column({ type: 'boolean', default: false })
  autoApproved: boolean;

  @Column({ type: 'text', nullable: true })
  autoApprovalRule: string;

  @Column({ type: 'boolean', default: false })
  requiresPatientConsent: boolean;

  @Column({ type: 'boolean', default: false })
  patientConsentObtained: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  patientConsentDate: Date;

  @Column({ type: 'uuid', nullable: true })
  resultingPermissionId: string;

  @Column({ type: 'json', nullable: true })
  metadata: {
    departmentId?: string;
    projectId?: string;
    researchProtocol?: string;
  };
}
