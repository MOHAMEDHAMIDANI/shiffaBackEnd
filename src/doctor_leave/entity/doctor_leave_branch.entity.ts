import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorLeaveRequestEntity } from './doctor_leave.entity';
import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('doctor_leave_branch')
export class DoctorLeaveBranchEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorLeaveRequestEntity, (leave) => leave.branches, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'leave_id' })
  leave: DoctorLeaveRequestEntity;

  @Column({ name: 'leave_id' })
  leaveId: string;

  @ManyToOne(() => ClinicBranchEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_branch_id' })
  clinicBranch: ClinicBranchEntity;

  @Column({ name: 'clinic_branch_id' })
  clinicBranchId: string;
}
