import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { ClinicStaffEntity } from './clinic_staff.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

@Entity('staff_branch_associations')
@Unique(['staffId', 'branchId'])
@Index(['staffId'])
@Index(['branchId'])
export class StaffBranchAssociationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicStaffEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: ClinicStaffEntity;

  @Column({ name: 'staff_id' })
  staffId: string;

  @ManyToOne(() => ClinicBranchEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id' })
  branchId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
