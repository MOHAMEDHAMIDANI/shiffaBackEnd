import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  JoinColumn,
  OneToOne,
  Index,
} from 'typeorm';
import { DocumentPermissionEntity } from './document_permission.entity';

@Entity('access_policy')
@Index(['permissionId'])
export class AccessPolicyEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => DocumentPermissionEntity)
  @JoinColumn({ name: 'permission_id' })
  permission: DocumentPermissionEntity;

  @Column({ name: 'permission_id' })
  permissionId: string;

  @Column({ type: 'inet', array: true, nullable: true })
  allowedIpRanges: string[];

  @Column({ type: 'inet', array: true, nullable: true })
  deniedIpRanges: string[];

  @Column({ type: 'text', array: true, nullable: true })
  allowedCountries: string[];

  @Column({ type: 'text', array: true, nullable: true })
  deniedCountries: string[];

  @Column({ type: 'json', nullable: true })
  timeRestrictions: {
    daysOfWeek?: number[];
    startTime?: string;
    endTime?: string;
    timezone?: string;
    blackoutDates?: string[];
  };

  @Column({ type: 'text', array: true, nullable: true })
  allowedDeviceIds: string[];

  @Column({
    type: 'enum',
    enum: ['MOBILE', 'DESKTOP', 'TABLET', 'ANY'],
    default: 'ANY',
  })
  allowedDeviceTypes: 'MOBILE' | 'DESKTOP' | 'TABLET' | 'ANY';

  @Column({ type: 'integer', nullable: true })
  maxAccessesPerHour: number;

  @Column({ type: 'integer', nullable: true })
  maxAccessesPerDay: number;

  @Column({ type: 'integer', nullable: true })
  maxDownloadsPerDay: number;

  @Column({ type: 'boolean', default: false })
  requireMfa: boolean;

  @Column({ type: 'boolean', default: false })
  requireDeviceVerification: boolean;

  @Column({ type: 'boolean', default: false })
  requireVpn: boolean;

  @Column({ type: 'integer', nullable: true, default: 0 })
  minimumRiskScore: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'uuid' })
  createdBy: string;
}
