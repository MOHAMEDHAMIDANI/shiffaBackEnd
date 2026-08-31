import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import {
  staff_role_type,
  staff_status,
  employment_type,
  staff_permission,
} from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicRoleEntity } from './clinic_role.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Index,
  Unique,
  OneToMany,
} from 'typeorm';
import { StaffScheduleEntity } from './staff_schedule.entity';
import { StaffLeaveEntity } from './staff_leave.entity';
import { StaffBranchAssociationEntity } from './staff_branch_association.entity';
import { StaffAssignmentRoleEntity } from './staff_assignment_role.entity';

@Entity('clinic_staff')
@Unique(['clinicId', 'userId'])
@Index(['clinicId', 'status'])
@Index(['branchId', 'status'])
export class ClinicStaffEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE', eager: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Index()
  @Column({ name: 'user_id' })
  userId: string;

  // Branch is nullable; if null, the staff member is a clinic-wide administrator/manager
  @ManyToOne(() => ClinicBranchEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Index()
  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @ManyToOne(() => ClinicRoleEntity, {
    nullable: true,
    onDelete: 'SET NULL',
    eager: true,
  })
  @JoinColumn({ name: 'custom_role_id' })
  customRole: ClinicRoleEntity;

  @Index()
  @Column({ name: 'custom_role_id', nullable: true })
  customRoleId: string;

  @Index()
  @Column({
    type: 'enum',
    enum: staff_role_type,
    enumName: 'staff_role_type_enum',
  })
  role: staff_role_type;

  // Array of specific granular permissions this employee has
  @Column({ type: 'enum', enum: staff_permission, array: true, default: [] })
  permissions: staff_permission[];

  @Index()
  @Column({ type: 'enum', enum: staff_status, default: staff_status.ACTIVE })
  status: staff_status;

  @Column({
    type: 'enum',
    enum: employment_type,
    default: employment_type.FULL_TIME,
  })
  employmentType: employment_type;

  @Column({ type: 'timestamptz', nullable: true })
  hiredAt: Date;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  baseSalary: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  hourlyRate: number;

  // Work days logic or reference ID if using external systems
  @Column({ type: 'text', nullable: true })
  notes: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => StaffScheduleEntity, (schedule) => schedule.staff)
  schedules: StaffScheduleEntity[];

  @OneToMany(() => StaffLeaveEntity, (leave) => leave.staff)
  leaves: StaffLeaveEntity[];

  @OneToMany(() => StaffBranchAssociationEntity, (a) => a.staff)
  branchAssociations: StaffBranchAssociationEntity[];

  @OneToMany(() => StaffAssignmentRoleEntity, (r) => r.staffAssignment, {
    cascade: true,
  })
  roles: StaffAssignmentRoleEntity[];

  @ManyToOne('ServiceUnitEntity', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'service_unit_id' })
  serviceUnit: any;

  @Index()
  @Column({ name: 'service_unit_id', nullable: true })
  serviceUnitId: string;
}
