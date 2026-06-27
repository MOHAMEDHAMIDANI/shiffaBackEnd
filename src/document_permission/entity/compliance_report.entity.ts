import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('compliance_report')
@Index(['reportType', 'periodStart', 'periodEnd'])
export class ComplianceReportEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: [
      'HIPAA',
      'GDPR',
      'INTERNAL_AUDIT',
      'QUARTERLY',
      'ANNUAL',
      'INCIDENT',
    ],
  })
  reportType:
    | 'HIPAA'
    | 'GDPR'
    | 'INTERNAL_AUDIT'
    | 'QUARTERLY'
    | 'ANNUAL'
    | 'INCIDENT';

  @Column({ type: 'timestamptz' })
  periodStart: Date;

  @Column({ type: 'timestamptz' })
  periodEnd: Date;

  @Column({ type: 'uuid' })
  generatedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  generatedAt: Date;

  @Column({ type: 'json' })
  summary: {
    totalDocuments: number;
    totalPermissions: number;
    activePermissions: number;
    expiredPermissions: number;
    revokedPermissions: number;
  };

  @Column({ type: 'json' })
  accessStatistics: {
    totalAccesses: number;
    uniqueUsers: number;
    authorizedAccesses: number;
    unauthorizedAttempts: number;
    emergencyAccesses: number;
    averageAccessDuration: number;
  };

  @Column({ type: 'json' })
  securityEvents: {
    totalEvents: number;
    criticalEvents: number;
    highSeverityEvents: number;
    resolvedEvents: number;
    pendingReview: number;
  };

  @Column({ type: 'json' })
  violations: Array<{
    type: string;
    count: number;
    severity: string;
    examples: string[];
  }>;

  @Column({ type: 'json' })
  recommendations: string[];

  @Column({
    type: 'enum',
    enum: ['COMPLIANT', 'ISSUES_FOUND', 'CRITICAL_ISSUES'],
    default: 'COMPLIANT',
  })
  complianceStatus: 'COMPLIANT' | 'ISSUES_FOUND' | 'CRITICAL_ISSUES';

  @Column({ type: 'text', nullable: true })
  reportFileUrl: string;

  @Column({ type: 'boolean', default: false })
  reviewed: boolean;

  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date;
}
