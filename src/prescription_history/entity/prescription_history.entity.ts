import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index, ManyToOne, JoinColumn } from 'typeorm';

@Entity('prescription_history')
export class PrescriptionHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PrescriptionEntity)
  @JoinColumn({ name: 'prescription_id' })
  prescription: PrescriptionEntity;

  @Column({ name: 'prescription_id' })
  @Index()
  prescriptionId: string;

  @Column({ type: 'varchar', length: 50 })
  action: string;

  @Column({ type: 'uuid' })
  @Index()
  performedBy: string;

  @Column({ type: 'varchar', length: 50 })
  performedByType: string;

  @Column({ type: 'json', nullable: true })
  changeDetails: any;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  ipAddress: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  userAgent: string;

  @CreateDateColumn({ type: 'timestamptz' })
  @Index()
  timestamp: Date;
}
