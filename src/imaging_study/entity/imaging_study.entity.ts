import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type ImagingStudySource = 'SCANNER' | 'UPLOAD' | 'DEVICE';

/**
 * One imaging study of a patient, whatever its origin: a scanner through the
 * imaging gateway, a CD/USB/ZIP uploaded by staff, or a device in a clinic.
 * The images live in a medical_document (DICOM archive or files); the report,
 * when there is one, is the radiology_result of the linked order.
 */
@Entity('imaging_study')
@Index('IDX_imaging_study_patient', ['patientId'])
@Index('IDX_imaging_study_clinic', ['clinicId'])
export class ImagingStudyEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Null while a gateway study is not matched to a patient yet. */
  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  /** Facility that produced or imported the study. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', name: 'order_id', nullable: true })
  orderId: string | null;

  @Column({ type: 'varchar', length: 20, default: 'SCANNER' })
  source: ImagingStudySource;

  @Column({ type: 'uuid', name: 'document_id', nullable: true })
  documentId: string | null;

  @Column({ type: 'varchar', length: 128, name: 'study_instance_uid', nullable: true })
  studyInstanceUid: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  modality: string | null;

  @Column({ type: 'varchar', length: 128, name: 'body_part', nullable: true })
  bodyPart: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  @Column({ type: 'timestamptz', name: 'study_date', nullable: true })
  studyDate: Date | null;

  @Column({ type: 'int', name: 'series_count', nullable: true })
  seriesCount: number | null;

  @Column({ type: 'int', name: 'image_count', nullable: true })
  imageCount: number | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  /** The patient sees it in their app (images once the report is signed). */
  @Column({ type: 'boolean', name: 'shared_with_patient', default: true })
  sharedWithPatient: boolean;

  /** Images replaced by a redo before the exam was sent: kept, imaging staff only. */
  @Column({ type: 'timestamptz', name: 'superseded_at', nullable: true })
  supersededAt: Date | null;

  @Column({ type: 'varchar', length: 500, name: 'superseded_reason', nullable: true })
  supersededReason: string | null;

  /** PENDING: arrived after the exam was sent, staff must decide. RESOLVED: decided (order_id says where it went). */
  @Column({ type: 'varchar', length: 20, name: 'review_state', nullable: true })
  reviewState: 'PENDING' | 'RESOLVED' | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
