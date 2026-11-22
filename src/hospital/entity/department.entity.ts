import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { department_type } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { WardEntity } from './ward.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

/**
 * A hospital SERVICE (clinical: Cardiologie, Pédiatrie, Urgences…). It owns
 * wards/rooms/beds and has members (service_member) with a head of service.
 * Technical services (lab, pharmacy, radiology) are NOT rows here — they are
 * the internal facilities (child `clinic` rows), see HospitalServicesService.
 * The table keeps its historical name `department`.
 */

@Entity('department')
@Index(['clinicId', 'name'])
export class DepartmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ name: 'clinic_id', type: 'uuid' })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({
    type: 'enum',
    enum: department_type,
    default: department_type.GENERAL,
  })
  type: department_type;

  @Column({ type: 'text', nullable: true })
  description: string;

  /** Optional free-text specialty shown on the public page (e.g. "Cardiologie interventionnelle"). */
  @Column({ type: 'varchar', length: 120, nullable: true })
  specialty: string | null;

  /** Head of service (chef de service) — kept in sync with the HEAD service_member. */
  @ManyToOne(() => DoctorEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'head_doctor_id' })
  headDoctor: DoctorEntity | null;

  @Column({ type: 'uuid', name: 'head_doctor_id', nullable: true })
  headDoctorId: string | null;

  /**
   * Ticket queue hours of the service (same format as the branch: openDays
   * like ["sunday", …], times "HH:MM"). Empty = follows the branch hours.
   */
  @Column({ type: 'jsonb', name: 'open_days', nullable: true })
  openDays: string[] | null;

  @Column({ type: 'varchar', length: 8, name: 'opening_time', nullable: true })
  openingTime: string | null;

  @Column({ type: 'varchar', length: 8, name: 'closing_time', nullable: true })
  closingTime: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'jsonb', nullable: true })
  layoutData: any;

  @OneToMany(() => WardEntity, (ward) => ward.department)
  wards: WardEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
