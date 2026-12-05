import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';
import { payment_method, payment_status } from 'src/common/enum/all.enum';

@Entity('billing_payment')
export class BillingPaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: number;

  @Column({ type: 'enum', enum: payment_method, default: payment_method.CASH })
  method: payment_method;

  @Column({
    type: 'enum',
    enum: payment_status,
    default: payment_status.COMPLETED,
  })
  status: payment_status;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reference: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', name: 'created_by_id', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'paid_at' })
  paidAt: Date;

  /** Cash handed over by the patient (≥ amount): the receipt shows the change given back. */
  @Column({ type: 'decimal', precision: 10, scale: 2, name: 'cash_received', nullable: true })
  cashReceived: number | null;

  /** Sent by the screen: the same request sent twice records one payment. */
  @Column({ type: 'varchar', length: 80, name: 'client_key', nullable: true })
  clientKey: string | null;

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', name: 'cancelled_by_id', nullable: true })
  cancelledById: string | null;

  @Column({ type: 'varchar', length: 300, name: 'cancel_reason', nullable: true })
  cancelReason: string | null;
}
