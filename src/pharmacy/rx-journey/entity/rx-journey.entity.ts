import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { decimalTransformer } from '../../common/decimal.transformer';

/** Patient-side prompt "Get your medications from a pharmacy?" (plan step 08 §1). */
export enum RxPromptStatus {
  PENDING = 'PENDING',
  /** A request was sent */
  ACTED = 'ACTED',
  /** "I'll handle it myself" */
  DISMISSED = 'DISMISSED',
}

@Entity('pharmacy_rx_prompt')
@Unique('UQ_pharmacy_rx_prompt', ['prescriptionId', 'userId'])
@Index('IDX_pharmacy_rx_prompt_user', ['userId', 'status'])
export class RxPromptEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'prescription_id' })
  prescriptionId: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @Column({ type: 'varchar', length: 12, default: RxPromptStatus.PENDING })
  status: RxPromptStatus;

  @Column({ type: 'timestamptz', name: 'resolved_at', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

export enum RxRequestStatus {
  SENT = 'SENT',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  PREPARING = 'PREPARING',
  READY = 'READY',
  OUT_FOR_DELIVERY = 'OUT_FOR_DELIVERY',
  PICKED_UP = 'PICKED_UP',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

/** Statuses that still hold reserved stock. */
export const HOLDING_STATUSES = [RxRequestStatus.ACCEPTED, RxRequestStatus.PREPARING, RxRequestStatus.READY];
/** Statuses where the request is still open (not final). */
export const OPEN_STATUSES = [RxRequestStatus.SENT, ...HOLDING_STATUSES, RxRequestStatus.OUT_FOR_DELIVERY];

export enum FulfillmentMode {
  PICKUP = 'PICKUP',
  DELIVERY = 'DELIVERY',
}

export enum RxRejectionReason {
  OUT_OF_STOCK = 'OUT_OF_STOCK',
  CLOSED = 'CLOSED',
  OUT_OF_DELIVERY_ZONE = 'OUT_OF_DELIVERY_ZONE',
  INVALID_RX = 'INVALID_RX',
  OTHER = 'OTHER',
}

export interface RxRequestHistoryEntry {
  status: RxRequestStatus;
  at: string;
  byUserId: string | null;
  note?: string | null;
}

export interface RxRequestReservation {
  itemId: string;
  productId: string;
  lotId: string;
  qty: number;
}

export interface RxRequestQuoteLine {
  itemId: string;
  productId: string;
  productName: string;
  qty: number;
  unitPrice: number;
}

/**
 * A patient sends (part of) a prescription to one pharmacy (plan step 08 §3).
 * A 2-pharmacy split creates 2 requests sharing a groupId.
 */
@Entity('pharmacy_rx_request')
@Index('IDX_pharmacy_rx_request_clinic_status', ['clinicId', 'status'])
@Index('IDX_pharmacy_rx_request_user', ['userId', 'createdAt'])
@Index('IDX_pharmacy_rx_request_prescription', ['prescriptionId'])
@Unique('UQ_pharmacy_rx_request_number', ['clinicId', 'number'])
export class RxRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40 })
  number: string;

  /** The pharmacy */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', name: 'prescription_id' })
  prescriptionId: string;

  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @Column({ type: 'uuid', name: 'group_id' })
  groupId: string;

  /** Prescription items this pharmacy handles */
  @Column({ type: 'uuid', name: 'item_ids', array: true })
  itemIds: string[];

  @Column({ type: 'varchar', length: 10, name: 'fulfillment_mode' })
  fulfillmentMode: FulfillmentMode;

  @Column({ type: 'uuid', name: 'address_id', nullable: true })
  addressId: string | null;

  /** Delivery address copied at request time */
  @Column({ type: 'jsonb', name: 'delivery_address', nullable: true })
  deliveryAddress: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 20, default: RxRequestStatus.SENT })
  status: RxRequestStatus;

  @Column({ type: 'varchar', length: 25, name: 'rejection_reason', nullable: true })
  rejectionReason: RxRejectionReason | null;

  @Column({ type: 'varchar', length: 255, name: 'rejection_text', nullable: true })
  rejectionText: string | null;

  @Column({ type: 'jsonb', name: 'quote_lines', default: () => "'[]'" })
  quoteLines: RxRequestQuoteLine[];

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'quoted_total', nullable: true, transformer: decimalTransformer })
  quotedTotal: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'delivery_fee', nullable: true, transformer: decimalTransformer })
  deliveryFee: number | null;

  @Column({ type: 'timestamptz', name: 'estimated_ready_at', nullable: true })
  estimatedReadyAt: Date | null;

  @Column({ type: 'varchar', length: 500, name: 'patient_note', nullable: true })
  patientNote: string | null;

  @Column({ type: 'varchar', length: 500, name: 'pharmacy_note', nullable: true })
  pharmacyNote: string | null;

  /** 6 digits shown to the patient, checked at the counter */
  @Column({ type: 'varchar', length: 6, name: 'pickup_code' })
  pickupCode: string;

  @Column({ type: 'jsonb', name: 'status_history', default: () => "'[]'" })
  statusHistory: RxRequestHistoryEntry[];

  /** Lots reserved on accept (released on cancel / expiry / dispense) */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  reservations: RxRequestReservation[];

  /** SENT → EXPIRED after this time; READY → EXPIRED after the hold time */
  @Column({ type: 'timestamptz', name: 'expires_at', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'numeric', precision: 7, scale: 2, name: 'distance_km', nullable: true, transformer: decimalTransformer })
  distanceKm: number | null;

  @Column({ type: 'uuid', name: 'dispense_id', nullable: true })
  dispenseId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

@Entity('patient_favorite_pharmacy')
@Unique('UQ_patient_favorite_pharmacy', ['userId', 'clinicId'])
export class PatientFavoritePharmacyEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

@Entity('patient_address')
@Index('IDX_patient_address_user', ['userId'])
export class PatientAddressEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  /** "Maison", "Travail"… */
  @Column({ type: 'varchar', length: 50 })
  label: string;

  @Column({ type: 'varchar', length: 255, name: 'address_line' })
  addressLine: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  wilaya: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  commune: string | null;

  @Column({ type: 'double precision', nullable: true })
  lat: number | null;

  @Column({ type: 'double precision', nullable: true })
  lng: number | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  instructions: string | null;

  @Column({ type: 'boolean', name: 'is_default', default: false })
  isDefault: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
