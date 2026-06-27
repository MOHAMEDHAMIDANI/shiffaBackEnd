import { bed_status, bed_type } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { RoomEntity } from './room.entity';
import { BedAssignmentEntity } from './bed_assignment.entity';

@Entity('bed')
@Index(['roomId', 'bedNumber'])
export class BedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => RoomEntity, (room) => room.beds, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'room_id' })
  room: RoomEntity;

  @Index()
  @Column({ name: 'room_id', type: 'uuid' })
  roomId: string;

  @Column({ type: 'varchar', length: 50 })
  bedNumber: string;

  /** X coordinate for visual floor map rendering */
  @Column({ type: 'double precision', default: 0 })
  coordX: number;

  /** Y coordinate for visual floor map rendering */
  @Column({ type: 'double precision', default: 0 })
  coordY: number;

  @Column({ type: 'enum', enum: bed_type, default: bed_type.STANDARD })
  bedType: bed_type;

  @Index()
  @Column({ type: 'enum', enum: bed_status, default: bed_status.AVAILABLE })
  status: bed_status;

  @Column({ type: 'boolean', default: false })
  hasOxygen: boolean;

  @Column({ type: 'boolean', default: false })
  isElectric: boolean;

  @Column({ type: 'boolean', default: false })
  hasMonitor: boolean;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => BedAssignmentEntity, (assignment) => assignment.bed)
  assignments: BedAssignmentEntity[];
}
