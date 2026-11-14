import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * 3D and 2D dental scan/imaging record.
 *
 * Supports intraoral scans (STL/OBJ/PLY), CBCT scans (DICOM),
 * and traditional X-rays (periapical, bitewing, panoramic).
 * Files are stored in Supabase/R2; this entity holds metadata + storage key.
 */
@Entity('specialty_dental_scan')
@Index(['branchId', 'patientId'])
export class DentalScanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  @Index()
  patientId: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  @Index()
  branchId: string;

  @Column({ type: 'uuid', name: 'recorded_by' })
  recordedBy: string;

  /** Optional link to the visit */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  // ─── Scan classification ────────────────────────

  /** File format: STL, OBJ, PLY, DICOM, JPEG, PNG */
  @Column({ type: 'varchar', length: 10, name: 'file_type' })
  fileType: string;

  /** Scan type: intraoral, cbct, panoramic, periapical, bitewing, cephalometric */
  @Column({ type: 'varchar', length: 30, name: 'scan_type' })
  scanType: string;

  /** Scanner brand: 3Shape, Medit, iTero, Carestream, etc. */
  @Column({
    type: 'varchar',
    length: 50,
    nullable: true,
    name: 'scanner_brand',
  })
  scannerBrand: string | null;

  /** Human-readable title / description */
  @Column({ type: 'varchar', length: 200, nullable: true })
  title: string | null;

  // ─── Storage ────────────────────────────────────

  /** Path/key in Supabase/R2 bucket */
  @Column({ type: 'varchar', name: 'storage_key' })
  storageKey: string;

  /** Original filename */
  @Column({ type: 'varchar', length: 255, name: 'original_filename' })
  originalFilename: string;

  /** File size in bytes */
  @Column({ type: 'bigint', name: 'file_size_bytes' })
  fileSizeBytes: number;

  /** MIME type */
  @Column({ type: 'varchar', length: 100, name: 'mime_type', nullable: true })
  mimeType: string | null;

  // ─── Tooth linkage ──────────────────────────────

  /** FDI tooth numbers this scan covers (null = full arch / panoramic) */
  @Column({
    type: 'int',
    array: true,
    nullable: true,
    name: 'linked_tooth_numbers',
  })
  linkedToothNumbers: number[] | null;

  // ─── Lab sharing ────────────────────────────────

  /** One-time share link token (for lab sharing without login) */
  @Column({
    type: 'varchar',
    nullable: true,
    name: 'share_token',
    select: false,
  })
  shareToken: string | null;

  /** When the share token expires */
  @Column({
    type: 'timestamptz',
    nullable: true,
    name: 'share_token_expires_at',
  })
  shareTokenExpiresAt: Date | null;

  // ─── Annotations ────────────────────────────────

  /** Viewer annotation state (drawings, markers, notes — never queried) */
  @Column({ type: 'jsonb', nullable: true })
  annotations: Record<string, any> | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
