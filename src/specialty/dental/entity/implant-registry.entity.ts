import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

/**
 * Materials & implant registry.
 *
 * Tracks every material placed in a patient's mouth:
 * implants, crowns, bridges, composite fillings, amalgams, veneers.
 * Includes warranty tracking and follow-up alerts.
 */
@Entity('specialty_dental_implant_registry')
@Index(['branchId', 'patientId'])
export class ImplantRegistryEntity {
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

  /** Optional link to the visit when placed */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  /** FDI tooth number this material is on */
  @Column({ type: 'int', name: 'tooth_number' })
  toothNumber: number;

  /**
   * Material category: implant, crown, bridge, filling_composite,
   * filling_amalgam, veneer, inlay, onlay, post, core
   */
  @Column({ type: 'varchar', length: 30, name: 'material_type' })
  materialType: string;

  /** Brand / manufacturer */
  @Column({ type: 'varchar', length: 100, nullable: true })
  brand: string | null;

  /** Catalogue / reference number */
  @Column({
    type: 'varchar',
    length: 100,
    nullable: true,
    name: 'reference_number',
  })
  referenceNumber: string | null;

  /** Lot / batch number */
  @Column({ type: 'varchar', length: 100, nullable: true, name: 'lot_number' })
  lotNumber: string | null;

  /** Size / dimensions (e.g., "4.0 x 10mm" for implant) */
  @Column({ type: 'varchar', length: 50, nullable: true })
  size: string | null;

  /** Shade (for crowns, veneers — e.g., "A2") */
  @Column({ type: 'varchar', length: 20, nullable: true })
  shade: string | null;

  /** Material composition (ceramic, zirconia, composite, etc.) */
  @Column({ type: 'varchar', length: 50, nullable: true })
  material: string | null;

  /** Lab that fabricated (for crowns/bridges) */
  @Column({ type: 'varchar', length: 100, nullable: true, name: 'lab_name' })
  labName: string | null;

  /** Date the material was placed */
  @Column({ type: 'date', name: 'placed_date' })
  placedDate: Date;

  /** Warranty expiry date */
  @Column({ type: 'date', nullable: true, name: 'warranty_expiry' })
  warrantyExpiry: Date | null;

  /** Next follow-up check date */
  @Column({ type: 'date', nullable: true, name: 'next_followup' })
  nextFollowup: Date | null;

  /** Implant-specific: torque applied (Ncm) */
  @Column({ type: 'decimal', precision: 5, scale: 1, nullable: true })
  torque: number | null;

  /** Current status: active, removed, failed, replaced */
  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: string;

  /** Clinical notes */
  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
