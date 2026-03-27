import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import {
  queue_dispatch_mode,
  queue_session_status,
} from 'src/common/enum/all.enum';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity('branch_queue')
@Unique(['branchId', 'date'])
export class BranchQueueEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicBranchEntity)
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id' })
  branchId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'boolean', default: true })
  isSharedQueue: boolean;

  @Column({
    type: 'enum',
    enum: queue_session_status,
    default: queue_session_status.OPEN,
  })
  status: queue_session_status;

  @Column({
    type: 'enum',
    enum: queue_dispatch_mode,
    default: queue_dispatch_mode.MANUAL,
  })
  dispatchMode: queue_dispatch_mode;

  @Column({ type: 'int', default: 0 })
  currentTicketNumber: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
