import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  CreateDateColumn,
  Unique,
  JoinColumn,
} from 'typeorm';

@Entity('ratings')
@Unique(['user', 'doctor'])
@Unique(['user', 'branch'])
export class Rating {
  @Column({ type: 'uuid' })
  userId: string;
  @ManyToOne(() => UserEntity, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: UserEntity;
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'int', nullable: false })
  rating: number;

  @Column({ type: 'text', nullable: true })
  comment?: string;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => DoctorEntity, { nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor?: DoctorEntity;

  @Column({ type: 'uuid', name: 'doctor_id', nullable: true })
  doctorId?: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch?: ClinicBranchEntity;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId?: string;

  /** Hidden by platform moderation: excluded from public reviews and averages. */
  @Column({ type: 'timestamptz', name: 'hidden_at', nullable: true })
  hiddenAt?: Date | null;
}
