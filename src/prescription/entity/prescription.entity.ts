import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { QueueTicketEntity } from 'src/clinic_queue/entity/queue_ticket.entity';
import {
  prescription_status,
  prescription_type,
  dispensing_status,
} from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
  JoinColumn,
  ManyToOne,
} from 'typeorm';

@Entity('prescription')
export class PrescriptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true })
  userId: string;

  @ManyToOne(() => PatientEntity, { nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id', nullable: true })
  patientId: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId: string;

  /** Hospital service the prescription was written in (shown on the verify page, signed in v2). */
  @Column({ name: 'service_id', type: 'uuid', nullable: true })
  serviceId: string | null;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  @ManyToOne(() => QueueTicketEntity, { nullable: true })
  @JoinColumn({ name: 'queue_ticket_id' })
  queueTicket: QueueTicketEntity;

  @Column({ name: 'date_naissance', type: 'date', nullable: true })
  dateNaissance: Date;

  @Column({
    name: 'adresse_branche',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  adresseBranche: string;

  @Column({
    name: 'numero_branche',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  numeroBranche: string;

  @Column({ name: 'fait_a', type: 'varchar', length: 128, nullable: true })
  faitA: string;

  @Index({ unique: true, where: '"queue_ticket_id" IS NOT NULL' })
  @Column({ name: 'queue_ticket_id', type: 'uuid', nullable: true })
  queueTicketId: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  prescriptionNumber: string;

  @Column({
    type: 'enum',
    enum: prescription_type,
    default: prescription_type.SIMPLE,
  })
  prescriptionType: prescription_type;

  @Column({ type: 'date' })
  prescriptionDate: Date;

  @Column({ type: 'date', nullable: true })
  expiryDate: Date;

  @Column({
    type: 'enum',
    enum: prescription_status,
    default: prescription_status.ACTIVE,
  })
  status: prescription_status;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  diagnosis: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  notes: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  allergies: string;

  @Column({ type: 'int', nullable: true })
  refillsAllowed: number;

  @Column({ type: 'int', default: 0 })
  refillsUsed: number;

  @Column({ type: 'boolean', default: true })
  isRenewable: boolean;

  @Column({ type: 'int', default: 0 })
  numberOfRenewals: number;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  @Index()
  visitId: string;

  @ManyToOne(() => VisitEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit?: VisitEntity;

  @Column({ type: 'int', default: 90 })
  validityPeriodDays: number;

  @Column({ type: 'boolean', default: false })
  isElectronic: boolean;

  @Column({ type: 'text', nullable: true })
  qrCode: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  digitalSignature: string;

  @Column({ type: 'boolean', default: false })
  isPrinted: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  printedAt: Date;

  @Column({ type: 'boolean', default: false })
  isDispensed: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  dispensedAt: Date;

  @Column({ type: 'varchar', length: 200, nullable: true })
  dispensedBy: string;

  /** Pharmacy (clinic) that last dispensed this prescription (pharmacy module) */
  @Column({ type: 'uuid', name: 'dispensing_pharmacy_id', nullable: true })
  dispensingPharmacyId: string | null;

  /** User who last dispensed (the free-text `dispensedBy` is kept for compatibility) */
  @Column({ type: 'uuid', name: 'dispensed_by_user_id', nullable: true })
  dispensedByUserId: string | null;

  @Column({
    type: 'enum',
    enum: dispensing_status,
    default: dispensing_status.NOT_DISPENSED,
  })
  dispensingStatus: dispensing_status;

  @Column({ type: 'uuid', nullable: true, name: 'template_id' })
  templateId: string;

  /** Unique URL-safe token used in verification QR code and endpoint */
  @Column({ type: 'varchar', nullable: true, unique: true })
  verificationToken: string;

  /** SHA-256 hash of canonical prescription JSON representation */
  @Column({ type: 'varchar', nullable: true })
  canonicalHash: string;

  /** Ed25519 signature of canonicalHash generated by doctor's private key */
  @Column({ type: 'text', nullable: true })
  rxSignature: string;

  /** Timestamp when the prescription was cryptographically signed */
  @Column({ type: 'timestamptz', nullable: true })
  signedAt: Date;

  @OneToMany(() => PrescriptionItemEntity, (item) => item.prescription, {
    cascade: true,
  })
  items: PrescriptionItemEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
