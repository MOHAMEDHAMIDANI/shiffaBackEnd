import { Column, Entity, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { visit_status, visit_type } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';

@Entity('visit')
@Index(['clinicId', 'patientId'])
@Index(['clinicId', 'doctorId'])
@Index(['clinicId', 'status'])
export class VisitEntity extends BaseClinicScopedEntity {
  @Index()
  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'patient_id' })
  patient?: PatientEntity;

  @Column({ type: 'uuid', name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => DoctorEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'doctor_id' })
  doctor?: DoctorEntity;

  @ManyToOne(() => ClinicEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'clinic_id' })
  clinic?: ClinicEntity;

  /** Nullable for solo-mode doctors (no branch) */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @ManyToOne(() => ClinicBranchEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch?: ClinicBranchEntity | null;

  /** Clinical encounter date/time — distinct from createdAt (record-creation timestamp) */
  @Index()
  @Column({ type: 'timestamptz', name: 'visit_date', default: () => 'now()' })
  visitDate: Date;

  @Index()
  @Column({
    type: 'enum',
    enum: visit_type,
    default: visit_type.WALK_IN,
    name: 'visit_type',
  })
  visitType: visit_type;

  @Column({ type: 'text', name: 'chief_complaint', nullable: true })
  chiefComplaint: string | null;

  /** jsonb: { weight, height, bp, pulse, temp, spo2, ... } */
  @Column({ type: 'jsonb', nullable: true })
  vitals: Record<string, any> | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** jsonb array of ICD-10 or free-text diagnosis objects */
  @Column({ type: 'jsonb', name: 'diagnosis', nullable: true, default: [] })
  diagnosis: any[];

  /** Structured diagnoses picked from catalog or custom, with snapshot labels */
  @Column({
    type: 'jsonb',
    name: 'structured_diagnosis',
    nullable: true,
    default: () => "'[]'",
  })
  structuredDiagnosis: {
    catalogItemId?: string;
    code?: string;
    labelFr: string;
    labelAr?: string;
    source: 'clinic' | 'global' | 'custom';
    addedBy?: string;
    addedAt?: string;
  }[];

  /** Active chronic conditions for this patient recorded during visit */
  @Column({
    type: 'jsonb',
    name: 'chronic_conditions',
    nullable: true,
    default: () => "'[]'",
  })
  chronicConditions: {
    catalogItemId?: string;
    code?: string;
    labelFr: string;
    source: string;
  }[];

  /** jsonb array of medication references */
  @Column({ type: 'jsonb', name: 'medications', nullable: true, default: [] })
  medications: any[];

  /** jsonb array of procedure references */
  @Column({ type: 'jsonb', name: 'procedures', nullable: true, default: [] })
  procedures: any[];

  /** jsonb array of referral objects */
  @Column({ type: 'jsonb', nullable: true, default: [] })
  referrals: any[];

  /** jsonb array of R2 attachment URLs */
  @Column({
    type: 'jsonb',
    name: 'attachment_urls',
    nullable: true,
    default: [],
  })
  attachmentUrls: string[];

  @Column({ type: 'timestamptz', name: 'follow_up_date', nullable: true })
  followUpDate: Date | null;

  @Index()
  @Column({ type: 'enum', enum: visit_status, default: visit_status.DRAFT })
  status: visit_status;

  // ── Digital signature (see DocumentSigningService) ─────────────────────────
  @Column({ type: 'timestamptz', name: 'signed_at', nullable: true })
  signedAt: Date | null;

  @Column({ type: 'uuid', name: 'signed_by_doctor_id', nullable: true })
  signedByDoctorId: string | null;

  @Column({ type: 'varchar', length: 64, name: 'canonical_hash', nullable: true })
  canonicalHash: string | null;

  @Column({ type: 'text', name: 'doc_signature', nullable: true })
  docSignature: string | null;

  /** Issued before digital signing existed: keeps its QR, verifies as legacy. */
  @Column({ type: 'boolean', name: 'signature_legacy', default: false })
  signatureLegacy: boolean;

  @Column({ type: 'int', name: 'duration_minutes', nullable: true })
  durationMinutes: number | null;

  /** Linked appointment id (optional) */
  @Index()
  @Column({ type: 'uuid', name: 'appointment_id', nullable: true })
  appointmentId: string | null;
}
