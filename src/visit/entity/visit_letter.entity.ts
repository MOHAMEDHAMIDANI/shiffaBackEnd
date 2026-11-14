import { Column, Entity, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { VisitEntity } from './visit.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

@Entity('visit_letter')
@Index(['clinicId', 'visitId'])
@Index(['clinicId', 'patientId'])
export class VisitLetterEntity extends BaseClinicScopedEntity {
  @Column({ type: 'uuid', name: 'visit_id' })
  @Index()
  visitId: string;

  @ManyToOne(() => VisitEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_id' })
  visit?: VisitEntity;

  @Column({ type: 'uuid', name: 'patient_id' })
  @Index()
  patientId: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient?: PatientEntity;

  @Column({ type: 'uuid', name: 'doctor_id' })
  @Index()
  doctorId: string;

  @ManyToOne(() => DoctorEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor?: DoctorEntity;

  @Column({ type: 'uuid', name: 'catalog_item_id', nullable: true })
  catalogItemId: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  category: string | null; // 'certificat' | 'arret_travail' | 'orientation' | 'aptitude'

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text' })
  body: string; // Snapshot of the rendered text with variables filled in

  @Column({ type: 'jsonb', nullable: true, default: () => "'{}'" })
  variables: Record<string, any>;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'qr_token' })
  @Index()
  qrToken: string | null;

  @Column({ type: 'boolean', default: true, name: 'include_in_report' })
  includeInReport: boolean;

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
}
