import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { leave_request_status, leave_type } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { DoctorLeaveBranchEntity } from './doctor_leave_branch.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';

@Entity('doctor_leave_request')
export class DoctorLeaveRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => ClinicEntity, { nullable: true })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id', nullable: true })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @ManyToOne(() => ClinicStaffEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'staff_assignment_id' })
  staffAssignment: ClinicStaffEntity | null;

  @Column({ name: 'staff_assignment_id', nullable: true })
  staffAssignmentId: string | null;

  @Column({ type: 'date' })
  startDate: Date;

  @Column({ type: 'date' })
  endDate: Date;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  reason: string;

  @Column({ type: 'enum', enum: leave_type, default: leave_type.SICK })
  leaveType: leave_type;

  @Column({
    type: 'enum',
    enum: leave_request_status,
    default: leave_request_status.PENDING,
  })
  status: leave_request_status;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'approved_by' })
  approvedBy: UserEntity;

  @Column({ name: 'approved_by', nullable: true })
  approvedById: string;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt: Date;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  rejectionReason: string;

  @Column({ type: 'text', nullable: true })
  attachmentUrl: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => DoctorLeaveBranchEntity, (branch) => branch.leave, {
    cascade: true,
  })
  branches: DoctorLeaveBranchEntity[];
}
