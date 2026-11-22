import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../common/decimal.transformer';

export enum PriceRounding {
  NONE = 'NONE',
  ONE = 'ONE',
  FIVE = 'FIVE',
  TEN = 'TEN',
}

export enum ReceiptPaper {
  MM80 = 'MM80',
  A4 = 'A4',
}

/**
 * One row per pharmacy. Every Algerian pricing / Chifa rule is configurable
 * here and must be validated by a practising pharmacist before go-live.
 */
@Entity('pharmacy_settings')
export class PharmacySettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id', unique: true })
  clinicId: string;

  // ── Pricing ─────────────────────────────────────────────
  /** Supplément d'Honoraire Pharmaceutique per box (DA) */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'shp_amount', default: 0, transformer: decimalTransformer })
  shpAmount: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'default_margin_rate', default: 0, transformer: decimalTransformer })
  defaultMarginRate: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'default_tva_rate', default: 0, transformer: decimalTransformer })
  defaultTvaRate: number;

  @Column({ type: 'varchar', length: 10, name: 'price_rounding', default: PriceRounding.NONE })
  priceRounding: PriceRounding;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'max_counter_discount', default: 0, transformer: decimalTransformer })
  maxCounterDiscount: number;

  @Column({ type: 'boolean', name: 'show_prices_publicly', default: false })
  showPricesPublicly: boolean;

  // ── Stock ───────────────────────────────────────────────
  @Column({ type: 'int', name: 'low_stock_default', default: 5 })
  lowStockDefault: number;

  @Column({ type: 'int', name: 'expiry_alert_days', default: 90 })
  expiryAlertDays: number;

  @Column({ type: 'int', name: 'cover_days', default: 30 })
  coverDays: number;

  @Column({ type: 'boolean', name: 'allow_negative_stock', default: false })
  allowNegativeStock: boolean;

  @Column({ type: 'int', name: 'inventory_recount_threshold', default: 5 })
  inventoryRecountThreshold: number;

  // ── Cash register ───────────────────────────────────────
  @Column({ type: 'boolean', name: 'require_cash_session_for_sale', default: true })
  requireCashSessionForSale: boolean;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'cash_variance_tolerance', default: 0, transformer: decimalTransformer })
  cashVarianceTolerance: number;

  // ── Receipt ─────────────────────────────────────────────
  @Column({ type: 'text', name: 'receipt_header', nullable: true })
  receiptHeader: string | null;

  @Column({ type: 'text', name: 'receipt_footer', nullable: true })
  receiptFooter: string | null;

  @Column({ type: 'varchar', length: 10, name: 'receipt_paper', default: ReceiptPaper.MM80 })
  receiptPaper: ReceiptPaper;

  @Column({ type: 'boolean', name: 'auto_print_receipt', default: true })
  autoPrintReceipt: boolean;

  // ── Patient requests & delivery ─────────────────────────
  @Column({ type: 'boolean', name: 'accepts_rx_requests', default: true })
  acceptsRxRequests: boolean;

  @Column({ type: 'int', name: 'request_auto_expire_minutes', default: 120 })
  requestAutoExpireMinutes: number;

  @Column({ type: 'int', name: 'reservation_hold_hours', default: 48 })
  reservationHoldHours: number;

  @Column({ type: 'boolean', name: 'delivery_enabled', default: false })
  deliveryEnabled: boolean;

  @Column({ type: 'decimal', precision: 6, scale: 2, name: 'delivery_radius_km', default: 5, transformer: decimalTransformer })
  deliveryRadiusKm: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'delivery_fee', default: 0, transformer: decimalTransformer })
  deliveryFee: number;

  // ── Chifa / credits ─────────────────────────────────────
  @Column({ type: 'boolean', name: 'chifa_enabled', default: false })
  chifaEnabled: boolean;

  @Column({ type: 'varchar', length: 50, name: 'chifa_agreement_number', nullable: true })
  chifaAgreementNumber: string | null;

  @Column({ type: 'boolean', name: 'shp_reimbursed', default: true })
  shpReimbursed: boolean;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'default_credit_limit', default: 5000, transformer: decimalTransformer })
  defaultCreditLimit: number;

  @Column({ type: 'boolean', name: 'show_credit_to_patient', default: false })
  showCreditToPatient: boolean;

  /** Daily SMS reminder to customers who owe money (off by default) */
  @Column({ type: 'boolean', name: 'credit_sms_reminders', default: false })
  creditSmsReminders: boolean;

  /** Remind when the last payment is older than this many days */
  @Column({ type: 'int', name: 'credit_sms_after_days', default: 30 })
  creditSmsAfterDays: number;

  /** At most one reminder every N days per customer */
  @Column({ type: 'int', name: 'credit_sms_every_days', default: 15 })
  creditSmsEveryDays: number;

  @Column({ type: 'uuid', name: 'updated_by_id', nullable: true })
  updatedById: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
