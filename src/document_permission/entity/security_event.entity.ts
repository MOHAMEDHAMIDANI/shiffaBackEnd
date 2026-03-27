import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('security_event')
@Index(['eventType', 'detectedAt'])
@Index(['severity', 'reviewed'])
@Index(['userId', 'detectedAt'])
export class SecurityEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: [
      'UNAUTHORIZED_ACCESS',
      'MASS_DOWNLOAD',
      'SUSPICIOUS_LOCATION',
      'BRUTE_FORCE',
      'POLICY_VIOLATION',
      'RAPID_ACCESS_PATTERN',
      'GEOGRAPHIC_ANOMALY',
      'TIME_ANOMALY',
      'FAILED_MFA',
      'DEVICE_MISMATCH',
      'EXPIRED_PERMISSION_USE',
      'DELEGATION_ABUSE',
      'DATA_EXFILTRATION_ATTEMPT',
    ],
  })
  eventType:
    | 'UNAUTHORIZED_ACCESS'
    | 'MASS_DOWNLOAD'
    | 'SUSPICIOUS_LOCATION'
    | 'BRUTE_FORCE'
    | 'POLICY_VIOLATION'
    | 'RAPID_ACCESS_PATTERN'
    | 'GEOGRAPHIC_ANOMALY'
    | 'TIME_ANOMALY'
    | 'FAILED_MFA'
    | 'DEVICE_MISMATCH'
    | 'EXPIRED_PERMISSION_USE'
    | 'DELEGATION_ABUSE'
    | 'DATA_EXFILTRATION_ATTEMPT';

  @Column({ type: 'uuid', nullable: true })
  userId: string;

  @Column({ type: 'uuid', nullable: true })
  documentId: string;

  @Column({ type: 'uuid', nullable: true })
  permissionId: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'enum', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] })
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

  @CreateDateColumn({ type: 'timestamptz' })
  detectedAt: Date;

  @Column({ type: 'inet', nullable: true })
  ipAddress: string;

  @Column({ type: 'text', nullable: true })
  location: string;

  @Column({ type: 'json', nullable: true })
  eventDetails: {
    attemptCount?: number;
    timeWindow?: string;
    threshold?: number;
    actualValue?: number;
    riskFactors?: string[];
  };

  @Column({ type: 'boolean', default: false })
  wasBlocked: boolean;

  @Column({ type: 'text', nullable: true })
  actionTaken: string;

  @Column({ type: 'boolean', default: false })
  reviewed: boolean;

  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date;

  @Column({ type: 'text', nullable: true })
  reviewNotes: string;

  @Column({ type: 'boolean', default: false })
  falsePositive: boolean;
}
