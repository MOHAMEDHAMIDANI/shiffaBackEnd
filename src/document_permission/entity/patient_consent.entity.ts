import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('patient_consent')
@Index(['patientId', 'isActive'])
@Index(['consentType', 'isActive'])
export class PatientConsentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  patientId: string;

  @Column({
    type: 'enum',
    enum: [
      'GENERAL_TREATMENT',
      'DATA_SHARING',
      'RESEARCH',
      'TEACHING',
      'EMERGENCY_ACCESS',
      'THIRD_PARTY_SHARING',
    ],
  })
  consentType:
    | 'GENERAL_TREATMENT'
    | 'DATA_SHARING'
    | 'RESEARCH'
    | 'TEACHING'
    | 'EMERGENCY_ACCESS'
    | 'THIRD_PARTY_SHARING';

  @Column({ type: 'text' })
  description: string;

  @CreateDateColumn({ type: 'timestamptz' })
  givenAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date;

  @Column({ type: 'text', nullable: true })
  consentFormUrl: string;

  @Column({ type: 'text', nullable: true })
  signatureData: string;

  @Column({ type: 'inet', nullable: true })
  ipAddress: string;

  @Column({ type: 'uuid', nullable: true })
  witnessedBy: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date;

  @Column({ type: 'text', nullable: true })
  revokeReason: string;

  @Column({ type: 'json', nullable: true })
  scope: {
    allowedPurposes?: string[];
    allowedRecipients?: string[];
    allowedDuration?: string;
    restrictions?: string[];
  };

  @Column({ type: 'json', nullable: true })
  metadata: {
    language?: string;
    consentVersion?: string;
    legalBasis?: string;
  };
}
