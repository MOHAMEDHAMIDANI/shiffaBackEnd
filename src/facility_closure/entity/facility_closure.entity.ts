import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum closure_reason {
  VACATION = 'VACATION',
  HOLIDAY = 'HOLIDAY',
  WORKS = 'WORKS',
  OTHER = 'OTHER',
}

/**
 * A facility (or one branch / one hospital service) closed on a date range,
 * both days included. While closed it receives nothing: no appointments,
 * tickets, requests or referrals (see AvailabilityService).
 */
@Entity('facility_closure')
@Index(['clinicId', 'startDate', 'endDate'])
export class FacilityClosureEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'clinic_id', type: 'uuid' })
  clinicId: string;

  /** null = the whole facility */
  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId: string | null;

  /** set = only this hospital service */
  @Column({ name: 'service_id', type: 'uuid', nullable: true })
  serviceId: string | null;

  /** "YYYY-MM-DD" */
  @Column({ name: 'start_date', type: 'date' })
  startDate: string;

  @Column({ name: 'end_date', type: 'date' })
  endDate: string;

  @Column({ type: 'varchar', length: 20, default: closure_reason.VACATION })
  reason: closure_reason;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
