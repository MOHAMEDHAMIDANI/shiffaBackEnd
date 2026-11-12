import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';

/** A physical till (plan step 05). Each pharmacy gets "Comptoir 1" by default. */
@Entity('pharmacy_cash_register')
export class CashRegisterEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 60 })
  name: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}

export enum CashSessionStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

/** A shift on a register: opening float → movements → count at close. */
@Entity('pharmacy_cash_session')
@Index('IDX_pharmacy_cash_session_clinic_status', ['clinicId', 'status'])
export class CashSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'register_id' })
  registerId: string;

  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'varchar', length: 10, default: CashSessionStatus.OPEN })
  status: CashSessionStatus;

  @Column({ type: 'uuid', name: 'opened_by_id' })
  openedById: string;

  @Column({ type: 'timestamptz', name: 'opened_at', default: () => 'now()' })
  openedAt: Date;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'opening_float', default: 0, transformer: decimalTransformer })
  openingFloat: number;

  @Column({ type: 'uuid', name: 'closed_by_id', nullable: true })
  closedById: string | null;

  @Column({ type: 'timestamptz', name: 'closed_at', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'expected_cash', nullable: true, transformer: decimalTransformer })
  expectedCash: number | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'counted_cash', nullable: true, transformer: decimalTransformer })
  countedCash: number | null;

  /** Count per banknote / coin, e.g. { "2000": 3, "1000": 5, … } */
  @Column({ type: 'jsonb', name: 'count_detail', nullable: true })
  countDetail: Record<string, number> | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  variance: number | null;

  @Column({ type: 'varchar', length: 255, name: 'variance_reason', nullable: true })
  varianceReason: string | null;

  /** Totals per method computed at close (CASH, CARD, CHEQUE, REFUND, IN, OUT…) */
  @Column({ type: 'jsonb', nullable: true })
  totals: Record<string, number> | null;

  @Column({ type: 'varchar', length: 255, name: 'owner_note', nullable: true })
  ownerNote: string | null;
}

export enum CashMovementType {
  SALE = 'SALE',
  REFUND = 'REFUND',
  CREDIT_PAYMENT = 'CREDIT_PAYMENT',
  SUPPLIER_PAYMENT = 'SUPPLIER_PAYMENT',
  PETTY_CASH_OUT = 'PETTY_CASH_OUT',
  CASH_IN = 'CASH_IN',
  BANK_DEPOSIT = 'BANK_DEPOSIT',
}

export enum CashMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  CHEQUE = 'CHEQUE',
}

/** Every money movement of a session. amount: + into the drawer / − out. Append-only. */
@Entity('pharmacy_cash_movement')
@Index('IDX_pharmacy_cash_movement_session', ['sessionId', 'createdAt'])
export class CashMovementEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'session_id' })
  sessionId: string;

  @Column({ type: 'varchar', length: 20 })
  type: CashMovementType;

  @Column({ type: 'varchar', length: 10, default: CashMethod.CASH })
  method: CashMethod;

  @Column({ type: 'decimal', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'varchar', length: 25, name: 'source_type', nullable: true })
  sourceType: string | null;

  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null;

  @Column({ type: 'varchar', length: 40, name: 'source_number', nullable: true })
  sourceNumber: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  label: string | null;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
