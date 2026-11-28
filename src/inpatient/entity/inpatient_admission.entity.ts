import { Column, Entity, Index, ManyToOne, JoinColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { inpatient_status } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';

@Entity('inpatient_admission')
@Index(['clinicId', 'patientId'])
export class InpatientAdmissionEntity extends BaseClinicScopedEntity {
  @Index()
  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'uuid', name: 'doctor_id' })
  doctorId: string;

  /** Nullable for solo mode */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  /** Linked visit that triggered admission */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  /** The bed held by this stay (hospital). room/bed numbers below are its display copy. */
  @Index()
  @Column({ type: 'uuid', name: 'bed_id', nullable: true })
  bedId: string | null;

  /** Hospital service responsible for the patient (may differ from the bed's ward). */
  @Index()
  @Column({ type: 'uuid', name: 'service_id', nullable: true })
  serviceId: string | null;

  @Column({ type: 'varchar', length: 50, name: 'room_number', nullable: true })
  roomNumber: string | null;

  @Column({ type: 'varchar', length: 50, name: 'bed_number', nullable: true })
  bedNumber: string | null;

  @Column({ type: 'timestamptz', name: 'admission_date' })
  admissionDate: Date;

  @Column({ type: 'timestamptz', name: 'discharge_date', nullable: true })
  dischargeDate: Date | null;

  @Column({ type: 'text', name: 'treatment_plan', nullable: true })
  treatmentPlan: string | null;

  /** jsonb: [{ drugId, name, dosage, frequency, route, startDate, endDate }] */
  @Column({
    type: 'jsonb',
    name: 'medication_schedule',
    nullable: true,
    default: [],
  })
  medicationSchedule: any[];

  /** jsonb: [{ date, authorId, authorName, note, vitals: {...} }] */
  @Column({ type: 'jsonb', name: 'daily_notes', nullable: true, default: [] })
  dailyNotes: any[];

  @Index()
  @Column({
    type: 'enum',
    enum: inpatient_status,
    default: inpatient_status.ADMITTED,
  })
  status: inpatient_status;

  @Column({ type: 'uuid', name: 'discharged_by_id', nullable: true })
  dischargedById: string | null;

  @Column({ type: 'text', name: 'discharge_summary', nullable: true })
  dischargeSummary: string | null;

  /** Audit trail stored as jsonb array of change events */
  @Column({ type: 'jsonb', name: 'audit_trail', nullable: true, default: [] })
  auditTrail: any[];
}
