import { AncillaryOrderEntity } from './ancillary_order.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { radiology_report_status } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';

@Entity('radiology_result')
// One original report per order; addenda (parent_result_id set) share the order_id.
@Index('UQ_radiology_result_original', ['orderId'], {
  unique: true,
  where: '"parent_result_id" IS NULL',
})
export class RadiologyResultEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => AncillaryOrderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: AncillaryOrderEntity;

  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'radiologist_id' })
  radiologist: UserEntity;

  @Column({ type: 'uuid', name: 'radiologist_id', nullable: true })
  radiologistId: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'technician_id' })
  technician: UserEntity;

  @Column({ type: 'uuid', name: 'technician_id', nullable: true })
  technicianId: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'study_date' })
  studyDate: Date | null;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    name: 'dicom_study_instance_uid',
  })
  dicomStudyInstanceUid: string | null;

  @Column({ type: 'int', default: 0, name: 'dicom_series_count' })
  dicomSeriesCount: number;

  @Column({ type: 'int', default: 0, name: 'dicom_image_count' })
  dicomImageCount: number;

  @ManyToOne(() => MedicalDocumentEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'result_document_id' })
  resultDocument: MedicalDocumentEntity;

  @Column({ type: 'uuid', name: 'result_document_id', nullable: true })
  resultDocumentId: string | null;

  @Column({ type: 'text', nullable: true })
  findings: string;

  @Column({ type: 'text', nullable: true })
  impression: string;

  @Column({ type: 'text', nullable: true })
  recommendations: string;

  @Column({
    type: 'enum',
    enum: radiology_report_status,
    default: radiology_report_status.DRAFT,
    name: 'report_status',
  })
  reportStatus: radiology_report_status;

  @Column({ type: 'text', nullable: true, name: 'report_pdf_url' })
  reportPdfUrl: string | null;

  @Column({ type: 'boolean', default: false, name: 'is_critical' })
  isCritical: boolean;

  @Column({ type: 'text', nullable: true, name: 'critical_finding_note' })
  criticalFindingNote: string;

  @Column({ type: 'timestamptz', nullable: true, name: 'finalized_at' })
  finalizedAt: Date | null;

  @Column({ type: 'text', nullable: true, name: 'addendum_text' })
  addendumText: string;

  @Column({ type: 'timestamptz', nullable: true, name: 'addendum_at' })
  addendumAt: Date | null;

  // Report versioning / addendum (immutability enforcement)
  @Column({ type: 'int', default: 1 })
  version: number;

  @Index()
  @Column({ type: 'uuid', name: 'parent_result_id', nullable: true })
  parentResultId: string | null;

  @ManyToOne(() => RadiologyResultEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'parent_result_id' })
  parentResult: RadiologyResultEntity | null;

  /** Rich report body (sanitized TipTap HTML). `findings` keeps its plain-text version. */
  @Column({ type: 'text', nullable: true, name: 'report_html' })
  reportHtml: string | null;

  // ── Digital signature (see DocumentSigningService) ─────────────────────────
  /** Public verification token printed as a QR on the report. */
  @Column({ type: 'varchar', length: 100, nullable: true, name: 'qr_token' })
  qrToken: string | null;

  @Column({ type: 'timestamptz', name: 'signed_at', nullable: true })
  signedAt: Date | null;

  @Column({ type: 'uuid', name: 'signed_by_doctor_id', nullable: true })
  signedByDoctorId: string | null;

  @Column({ type: 'varchar', length: 64, name: 'canonical_hash', nullable: true })
  canonicalHash: string | null;

  @Column({ type: 'text', name: 'doc_signature', nullable: true })
  docSignature: string | null;

  /** Finalized before digital signing existed: keeps its QR, verifies as legacy. */
  @Column({ type: 'boolean', name: 'signature_legacy', default: false })
  signatureLegacy: boolean;

  // Archival reference
  @Column({ type: 'uuid', name: 'archived_document_id', nullable: true })
  archivedDocumentId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
