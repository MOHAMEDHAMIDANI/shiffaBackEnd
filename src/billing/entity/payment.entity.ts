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
}
