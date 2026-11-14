import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ClinicStaffEntity } from './clinic_staff.entity';
import { leave_type, leave_request_status } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

@Entity('staff_leave')
@Index(['staffId', 'status'])
export class StaffLeaveEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicStaffEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: ClinicStaffEntity;

  @Index()
  @Column({ name: 'staff_id' })
  staffId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @Column({ type: 'timestamptz' })
  startDate: Date;

  @Column({ type: 'timestamptz' })
  endDate: Date;

  @Column({ type: 'enum', enum: leave_type })
  leaveType: leave_type;

  @Column({
    type: 'enum',
    enum: leave_request_status,
    default: leave_request_status.PENDING,
  })
  status: leave_request_status;

  @Column({ type: 'text', nullable: true })
  reason: string;

  // The clinic admin/owner who approved or rejected the leave
  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'approved_by_id' })
  approvedBy: UserEntity;

  @Column({ name: 'approved_by_id', nullable: true })
  approvedById: string;

  @Column({ type: 'text', nullable: true })
  rejectionReason: string;

  @Column({ type: 'text', nullable: true })
  attachmentUrl: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
