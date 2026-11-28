import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type LabSpecimenStatus = 'PENDING' | 'COLLECTED' | 'REJECTED';

/** One tube, identified by the barcode printed on its label. */
@Entity('lab_specimen')
export class LabSpecimenEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @Column({ name: 'clinic_id', type: 'uuid' }) clinicId: string;
  @Column({ type: 'varchar', length: 20 }) barcode: string;
  @Column({ type: 'varchar', length: 20 }) tube: string;
  @Column({ name: 'specimen_type', type: 'varchar', length: 30 }) specimenType: string;
  @Column({ type: 'varchar', length: 10, default: 'PENDING' }) status: LabSpecimenStatus;
  @Column({ name: 'collected_at', type: 'timestamptz', nullable: true }) collectedAt: Date | null;
  @Column({ name: 'collected_by', type: 'uuid', nullable: true }) collectedBy: string | null;
  @Column({ name: 'rejection_reason', type: 'varchar', length: 300, nullable: true }) rejectionReason: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
