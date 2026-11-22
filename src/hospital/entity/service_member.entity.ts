import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { DepartmentEntity } from './department.entity';

/** Role of a person inside a hospital service. */
export enum service_member_role {
  HEAD = 'HEAD', // chef de service (a doctor)
  DOCTOR = 'DOCTOR',
  RESIDENT = 'RESIDENT',
  HEAD_NURSE = 'HEAD_NURSE', // surveillant(e) médical(e)
  NURSE = 'NURSE',
  SECRETARY = 'SECRETARY',
}

export const DOCTOR_SERVICE_ROLES = [
  service_member_role.HEAD,
  service_member_role.DOCTOR,
  service_member_role.RESIDENT,
];

/**
 * A doctor or staff member working in a hospital service (`department` row).
 * Exactly one of doctorId / staffId is set; userId is denormalised so one
 * person appears at most once per service.
 */
@Entity('service_member')
@Unique(['serviceId', 'userId'])
export class ServiceMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DepartmentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service: DepartmentEntity;

  @Index()
  @Column({ name: 'service_id', type: 'uuid' })
  serviceId: string;

  @Index()
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => DoctorEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity | null;

  @Index()
  @Column({ name: 'doctor_id', type: 'uuid', nullable: true })
  doctorId: string | null;

  @ManyToOne(() => ClinicStaffEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: ClinicStaffEntity | null;

  @Column({ name: 'staff_id', type: 'uuid', nullable: true })
  staffId: string | null;

  @Column({ type: 'varchar', length: 20 })
  role: service_member_role;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
