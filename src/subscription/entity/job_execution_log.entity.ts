import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';
import { job_execution_status } from 'src/common/enum/all.enum';

@Entity('job_execution_log')
export class JobExecutionLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200, name: 'job_name' })
  jobName: string;

  @Column({ type: 'enum', enum: job_execution_status })
  status: job_execution_status;

  @Column({ type: 'int', name: 'records_processed', default: 0 })
  recordsProcessed: number;

  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any> | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'executed_at' })
  executedAt: Date;
}
