import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  dicom_agent_command_status,
  dicom_agent_command_type,
} from 'src/common/enum/all.enum';

/**
 * A command sent from the Shiffa site to a facility's on-site DICOM agent.
 * The agent has no inbound port: commands are delivered in the reply to its
 * heartbeat (every 30 s) and acknowledged on the next call.
 */
@Entity('dicom_agent_command')
@Index('IDX_dicom_agent_command_clinic_status', ['clinicId', 'status'])
export class DicomAgentCommandEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'enum', enum: dicom_agent_command_type })
  type: dicom_agent_command_type;

  /** Command arguments. Secrets (ROTATE_SECRET) are removed once delivered. */
  @Column({ type: 'jsonb', nullable: true })
  payload: Record<string, any> | null;

  @Column({
    type: 'enum',
    enum: dicom_agent_command_status,
    default: dicom_agent_command_status.PENDING,
  })
  status: dicom_agent_command_status;

  /** What the agent reported back (echo result, logs, error message). */
  @Column({ type: 'jsonb', nullable: true })
  result: Record<string, any> | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string | null;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'timestamptz', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
