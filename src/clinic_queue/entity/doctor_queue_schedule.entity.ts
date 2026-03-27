import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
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

@Entity('doctor_queue_schedule')
@Unique(['doctorId', 'branchId'])
export class DoctorQueueScheduleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => ClinicBranchEntity)
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id' })
  branchId: string;

  @Column({ type: 'varchar', length: 5, nullable: true })
  morningOpenTime: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  morningCloseTime: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  afternoonOpenTime: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  afternoonCloseTime: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
