import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { clinic_member_source } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Index,
  Unique,
} from 'typeorm';

@Entity('clinic_member')
@Unique(['clinicId', 'userId'])
@Index(['clinicId', 'createdAt'])
export class ClinicMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ type: 'enum', enum: clinic_member_source })
  sourceType: clinic_member_source;

  @Column({ name: 'source_id', type: 'uuid', nullable: true })
  sourceId?: string;

  @Column({ name: 'source_branch_id', type: 'uuid', nullable: true })
  sourceBranchId?: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
