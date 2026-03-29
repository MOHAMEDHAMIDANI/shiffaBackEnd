import { ChargeType, ChargeStatus, PaymentMethod } from './charge.enums';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  BeforeInsert,
  OneToMany,
} from 'typeorm';

import { ChargeItemEntity } from './charge-item.entity';
import { ChargePaymentEntity } from './charge-payment.entity';

@Entity('charges')
@Index(['clinicId', 'status'])
@Index(['clinicId', 'createdAt'])
@Index(['patientId', 'status'])
export class ChargeEntity {
  // ─── Charge Details ──────────────────────────────────────────────────────────
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: number;

  @Column({ type: 'enum', enum: ChargeType, default: ChargeType.CONSULTATION })
  type: ChargeType;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  amountPaid: number | null;

  @Column({ type: 'enum', enum: PaymentMethod, nullable: true })
  paymentMethod: PaymentMethod | null;

  @Column({ type: 'enum', enum: ChargeStatus, default: ChargeStatus.PENDING })
  status: ChargeStatus;

  @Column({ type: 'timestamp', nullable: true })
  paidAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  dueDate: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 0 })
  taxRate: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Auto-generated reference number, e.g. FACT-20240001 */
  @Column({ type: 'varchar', length: 30, unique: true, nullable: true })
  referenceNumber: string | null;

  // ─── Relations ──────────────────────────────────────────────────────────────

  @Column({ type: 'uuid' })
  patientId: string;

  @ManyToOne('PatientEntity', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patientId' })
  patient: any;

  @Column({ type: 'uuid' })
  clinicId: string;

  @ManyToOne('ClinicEntity', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinicId' })
  clinic: any;

  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne('ClinicBranchEntity', { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'branchId' })
  branch: any;

  /** Optional link to an appointment */
  @Column({ type: 'uuid', nullable: true })
  appointmentId: string | null;

  /** Staff member who created the charge */
  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @OneToMany(() => ChargeItemEntity, (item) => item.charge)
  items: ChargeItemEntity[];

  @OneToMany(() => ChargePaymentEntity, (payment) => payment.charge)
  payments: ChargePaymentEntity[];

  // ─── Charge Details ──────────────────────────────────────────────────────────
}
