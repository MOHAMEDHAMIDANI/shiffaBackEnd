import { staff_role_type } from 'src/common/enum/all.enum';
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
import { ClinicStaffEntity } from './clinic_staff.entity';

/**
 * Allows one staff assignment (clinic_staff row) to hold MULTIPLE roles.
 *
 * Example: The single-doctor cabinet owner has:
 *   - StaffAssignmentRoleEntity { role: CLINIC_ADMIN, isPrimary: true }
 *   - StaffAssignmentRoleEntity { role: DOCTOR,       isPrimary: false }
 *
 * The `clinic_staff.role` column is kept as a legacy cache containing the
 * primary role so that all existing guards and queries continue to work
 * without modification.
 */
@Entity('staff_assignment_role')
@Unique(['staffId', 'role'])
export class StaffAssignmentRoleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'staff_id' })
  staffId: string;

  @Column({
    type: 'enum',
    enum: staff_role_type,
    enumName: 'staff_role_type_enum',
  })
  role: staff_role_type;

  /**
   * If true, this role drives the default dashboard layout after login.
   * Only one role per staff assignment should be primary at a time.
   */
  @Column({ type: 'boolean', default: false, name: 'is_primary' })
  isPrimary: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @ManyToOne(() => ClinicStaffEntity, (s) => s.roles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staffAssignment: ClinicStaffEntity;
}
