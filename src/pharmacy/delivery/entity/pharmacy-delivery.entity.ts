import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { decimalTransformer } from '../../common/decimal.transformer';
import { DeliveryFailureReason, DeliveryStatus } from '../delivery-state';

export enum DeliveryProviderCode {
  /** The pharmacy's own delivery person */
  INTERNAL = 'INTERNAL',
  /** Future Shiffa courier network */
  SHIFFA_COURIER = 'SHIFFA_COURIER',
  /** Future third-party provider */
  EXTERNAL = 'EXTERNAL',
}

export enum DeliveryPaymentMode {
  PREPAID = 'PREPAID',
  CASH_ON_DELIVERY = 'CASH_ON_DELIVERY',
}

/** A home delivery of a dispensed patient request (plan step 09). */
@Entity('pharmacy_delivery')
@Index('IDX_pharmacy_delivery_clinic_status', ['clinicId', 'status'])
@Unique('UQ_pharmacy_delivery_number', ['clinicId', 'number'])
export class PharmacyDeliveryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40 })
  number: string;

  /** The pharmacy */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Index('IDX_pharmacy_delivery_request')
  @Column({ type: 'uuid', name: 'request_id', nullable: true })
  requestId: string | null;

  @Column({ type: 'uuid', name: 'sale_id', nullable: true })
  saleId: string | null;

  @Column({ type: 'uuid', name: 'patient_user_id' })
  patientUserId: string;

  @Column({ type: 'varchar', length: 20, default: DeliveryProviderCode.INTERNAL })
  provider: DeliveryProviderCode;

  @Column({ type: 'uuid', name: 'courier_user_id', nullable: true })
  courierUserId: string | null;

  @Column({ type: 'varchar', length: 100, name: 'courier_name', nullable: true })
  courierName: string | null;

  @Column({ type: 'varchar', length: 30, name: 'courier_phone', nullable: true })
  courierPhone: string | null;

  @Column({ type: 'varchar', length: 255, name: 'pickup_address', nullable: true })
  pickupAddress: string | null;

  @Column({ type: 'double precision', name: 'pickup_lat', nullable: true })
  pickupLat: number | null;

  @Column({ type: 'double precision', name: 'pickup_lng', nullable: true })
  pickupLng: number | null;

  @Column({ type: 'uuid', name: 'dropoff_address_id', nullable: true })
  dropoffAddressId: string | null;

  @Column({ type: 'varchar', length: 255, name: 'dropoff_address' })
  dropoffAddress: string;

  @Column({ type: 'double precision', name: 'dropoff_lat', nullable: true })
  dropoffLat: number | null;

  @Column({ type: 'double precision', name: 'dropoff_lng', nullable: true })
  dropoffLng: number | null;

  @Column({ type: 'varchar', length: 30, name: 'dropoff_phone', nullable: true })
  dropoffPhone: string | null;

  @Column({ type: 'varchar', length: 255, name: 'dropoff_instructions', nullable: true })
  dropoffInstructions: string | null;

  @Column({ type: 'numeric', precision: 7, scale: 2, name: 'distance_km', nullable: true, transformer: decimalTransformer })
  distanceKm: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0, transformer: decimalTransformer })
  fee: number;

  @Column({ type: 'varchar', length: 20, name: 'payment_mode', default: DeliveryPaymentMode.PREPAID })
  paymentMode: DeliveryPaymentMode;

  /** What the courier collects at the door (COD: the delivery fee; the order itself is paid at dispensing) */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'amount_to_collect', default: 0, transformer: decimalTransformer })
  amountToCollect: number;

  @Column({ type: 'varchar', length: 20, default: DeliveryStatus.PENDING_ASSIGNMENT })
  status: DeliveryStatus;

  @Column({ type: 'varchar', length: 20, name: 'failure_reason', nullable: true })
  failureReason: DeliveryFailureReason | null;

  @Column({ type: 'varchar', length: 255, name: 'failure_note', nullable: true })
  failureNote: string | null;

  /** bcrypt hash of the 4-digit handover code */
  @Column({ type: 'varchar', length: 100, name: 'otp_hash', select: false })
  otpHash: string;

  /** Same code, encrypted, so the patient can see it */
  @Column({ type: 'text', name: 'otp_code', select: false, transformer: getEncryptionTransformer() })
  otpCode: string;

  @Column({ type: 'int', name: 'otp_attempts', default: 0 })
  otpAttempts: number;

  @Column({ type: 'boolean', name: 'otp_overridden', default: false })
  otpOverridden: boolean;

  @Column({ type: 'varchar', length: 500, name: 'proof_photo_url', nullable: true })
  proofPhotoUrl: string | null;

  @Column({ type: 'timestamptz', name: 'assigned_at', nullable: true }) assignedAt: Date | null;
  @Column({ type: 'timestamptz', name: 'picked_up_at', nullable: true }) pickedUpAt: Date | null;
  @Column({ type: 'timestamptz', name: 'delivered_at', nullable: true }) deliveredAt: Date | null;
  @Column({ type: 'timestamptz', name: 'failed_at', nullable: true }) failedAt: Date | null;
  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true }) cancelledAt: Date | null;
  @Column({ type: 'timestamptz', name: 'returned_at', nullable: true }) returnedAt: Date | null;

  /** Future live tracking */
  @Column({ type: 'double precision', name: 'last_lat', nullable: true }) lastLat: number | null;
  @Column({ type: 'double precision', name: 'last_lng', nullable: true }) lastLng: number | null;
  @Column({ type: 'timestamptz', name: 'last_location_at', nullable: true }) lastLocationAt: Date | null;

  @Column({ type: 'uuid', name: 'created_by_id', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** Live courier positions (created now, used by the future courier app). */
@Entity('pharmacy_delivery_tracking_point')
@Index('IDX_pharmacy_delivery_tracking', ['deliveryId', 'at'])
export class DeliveryTrackingPointEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'delivery_id' })
  deliveryId: string;

  @Column({ type: 'double precision' })
  lat: number;

  @Column({ type: 'double precision' })
  lng: number;

  @Column({ type: 'timestamptz' })
  at: Date;
}
