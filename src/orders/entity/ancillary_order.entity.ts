import { PatientEntity } from 'src/patient/entity/patient.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  ancillary_order_type,
  ancillary_order_status,
  order_priority,
  destination_mode,
  mwl_sync_status,
} from 'src/common/enum/all.enum';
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

@Entity('ancillary_order')
@Index(['status', 'type'])
export class AncillaryOrderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'varchar',
    length: 50,
    unique: true,
    name: 'accession_number',
  })
  accessionNumber: string;

  @Column({ type: 'enum', enum: ancillary_order_type })
  type: ancillary_order_type;

  @Index()
  @Column({
    type: 'enum',
    enum: ancillary_order_status,
    default: ancillary_order_status.DRAFT,
  })
  status: ancillary_order_status;

  @Column({
    type: 'enum',
    enum: order_priority,
    default: order_priority.ROUTINE,
  })
  priority: order_priority;

  @Column({ type: 'enum', enum: destination_mode, name: 'destination_mode' })
  destinationMode: destination_mode;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @ManyToOne(() => VisitEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'visit_id' })
  visit: VisitEntity;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'requester_id' })
  requester: UserEntity;

  @Column({ type: 'uuid', name: 'requester_id' })
  requesterId: string;

  @Column({ type: 'uuid', name: 'clinic_id', nullable: true })
  clinicId: string | null;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;


  @Column({
    type: 'varchar',
    length: 200,
    nullable: true,
    name: 'external_destination_name',
  })
  externalDestinationName: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'external_qr_token',
  })
  externalQrToken: string | null;

  @Column({ type: 'uuid', name: 'catalog_item_id', nullable: true })
  @Index()
  catalogItemId: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'qr_token',
  })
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

  @Column({ type: 'text', nullable: true, name: 'clinical_indication' })
  clinicalIndication: string;

  @Column({ type: 'text', nullable: true, name: 'special_instructions' })
  specialInstructions: string;

  @Column({ type: 'boolean', default: false, name: 'is_stat' })
  isStat: boolean;

  @Column({ type: 'timestamptz', nullable: true, name: 'scheduled_for' })
  scheduledFor: Date | null;

  @Column({
    type: 'timestamptz',
    nullable: true,
    name: 'result_acknowledged_at',
  })
  resultAcknowledgedAt: Date | null;

  @Column({ type: 'uuid', name: 'cancelled_by_id', nullable: true })
  cancelledById: string | null;

  @Column({ type: 'text', nullable: true, name: 'cancellation_reason' })
  cancellationReason: string;

  // ── Cross-clinic digital delivery fields (SHIFFA_RADIOLOGY mode) ──
  @Index()
  @Column({ type: 'uuid', name: 'ordering_clinic_id', nullable: true })
  orderingClinicId: string | null;

  @Column({ type: 'uuid', name: 'ordering_clinic_patient_id', nullable: true })
  orderingClinicPatientId: string | null; // patientId in the *ordering* clinic's scope

  @Index()
  @Column({ type: 'uuid', name: 'destination_clinic_id', nullable: true })
  destinationClinicId: string | null; // Shiffa radiology center receiving the order

  /** Branch of the performing facility handling the order (NULL = not yet taken by a branch). */
  @Column({ type: 'uuid', name: 'destination_branch_id', nullable: true })
  destinationBranchId: string | null;

  // ── Paper referral fields (PAPER_REFERRAL mode) ──────────────────
  @Column({
    type: 'varchar',
    length: 200,
    name: 'external_referring_doctor_name',
    nullable: true,
  })
  externalReferringDoctorName: string | null;

  @Column({
    type: 'varchar',
    length: 200,
    name: 'external_referring_clinic_name',
    nullable: true,
  })
  externalReferringClinicName: string | null;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'paper_order_reference',
    nullable: true,
  })
  paperOrderReference: string | null;

  // ── MWL tracking (all modes) ─────────────────────────────────────
  @Column({
    type: 'enum',
    enum: mwl_sync_status,
    name: 'mwl_sync_status',
    nullable: true,
  })
  // Only RADIOLOGY orders carry a value (set in OrdersService.createOrder).
  mwlSyncStatus: mwl_sync_status | null;

  /** Id of the worklist entry in the gateway's Orthanc (for deletion). */
  @Column({ type: 'varchar', length: 100, name: 'mwl_worklist_id', nullable: true })
  mwlWorklistId: string | null;

  @Column({ type: 'timestamptz', name: 'last_mwl_sync_at', nullable: true })
  lastMwlSyncAt: Date | null;

  @Column({ type: 'int', name: 'mwl_retry_count', default: 0 })
  mwlRetryCount: number;

  // ── Radiology department flow (RIS v2) ─────────────────────────────
  /** Exam from the center's catalog (radiology_exam). */
  @Column({ type: 'uuid', name: 'exam_id', nullable: true })
  examId: string | null;

  /** Booked by the patient online (vs. at the desk / referral). */
  @Column({ type: 'boolean', name: 'online_booked', default: false })
  onlineBooked: boolean;

  /** Queue ticket issued at check-in (room queue). */
  @Column({ type: 'uuid', name: 'queue_ticket_id', nullable: true })
  queueTicketId: string | null;

  @Column({ type: 'timestamptz', name: 'checked_in_at', nullable: true })
  checkedInAt: Date | null;

  /** This exam redoes another one, already sent (which stays as it is). */
  @Column({ type: 'uuid', name: 'repeat_of_order_id', nullable: true })
  repeatOfOrderId: string | null;

  @Column({ type: 'varchar', length: 500, name: 'repeat_reason', nullable: true })
  repeatReason: string | null;

  // Virtual property to hold type-specific details (populated dynamically)
  detail?: any;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
