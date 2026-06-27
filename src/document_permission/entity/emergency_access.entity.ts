import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('emergency_access')
@Index(['reviewStatus', 'accessedAt'])
@Index(['accessedBy', 'reviewedByCompliance'])
export class EmergencyAccessEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  documentId: string;

  @Column({ type: 'uuid' })
  patientId: string;

  @Column({ type: 'uuid' })
  accessedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  accessedAt: Date;

  @Column({ type: 'text' })
  justification: string;

  @Column({
    type: 'enum',
    enum: [
      'CARDIAC_EMERGENCY',
      'TRAUMA',
      'DRUG_INTERACTION',
      'ALLERGIES',
      'SURGERY',
      'OTHER',
    ],
  })
  emergencyType:
    | 'CARDIAC_EMERGENCY'
    | 'TRAUMA'
    | 'DRUG_INTERACTION'
    | 'ALLERGIES'
    | 'SURGERY'
    | 'OTHER';

  @Column({ type: 'inet' })
  ipAddress: string;

  @Column({ type: 'text', nullable: true })
  location: string;

  @Column({ type: 'text', nullable: true })
  witnessId: string;

  @Column({ type: 'text', array: true })
  documentsAccessed: string[];

  @Column({ type: 'integer' })
  durationMinutes: number;

  @Column({ type: 'boolean', default: false })
  reviewedByCompliance: boolean;

  @Column({ type: 'uuid', nullable: true })
  reviewedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date;

  @Column({
    type: 'enum',
    enum: ['JUSTIFIED', 'UNJUSTIFIED', 'PENDING', 'REQUIRES_INVESTIGATION'],
    default: 'PENDING',
  })
  reviewStatus:
    | 'JUSTIFIED'
    | 'UNJUSTIFIED'
    | 'PENDING'
    | 'REQUIRES_INVESTIGATION';

  @Column({ type: 'text', nullable: true })
  reviewNotes: string;

  @Column({ type: 'boolean', default: false })
  patientNotified: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  patientNotifiedAt: Date;

  @Column({ type: 'json', nullable: true })
  metadata: {
    hospitalUnit?: string;
    incidentId?: string;
    supervisorNotified?: boolean;
  };
}
