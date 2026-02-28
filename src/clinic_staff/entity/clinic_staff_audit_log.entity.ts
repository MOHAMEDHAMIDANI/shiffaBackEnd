import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicStaffEntity } from './clinic_staff.entity';
import { UserEntity } from 'src/user/entity/user.entity';

@Entity('clinic_staff_audit_log')
export class ClinicStaffAuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ name: 'staff_id', nullable: true })
  staffId: string;

  @ManyToOne(() => ClinicStaffEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'staff_id' })
  staff: ClinicStaffEntity;

  @Index()
  @Column({ name: 'changed_by_id' })
  changedById: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'changed_by_id' })
  changedBy: UserEntity;

  @Column({ type: 'varchar', length: 50 })
  action: string;

  @Column({ type: 'jsonb', nullable: true, name: 'old_values' })
  oldValues: any;

  @Column({ type: 'jsonb', nullable: true, name: 'new_values' })
  newValues: any;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
