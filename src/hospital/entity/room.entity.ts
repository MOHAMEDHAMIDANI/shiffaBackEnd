import { room_type } from 'src/common/enum/all.enum';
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
import { WardEntity } from './ward.entity';
import { BedEntity } from './bed.entity';

@Entity('room')
@Index(['wardId', 'roomNumber'])
export class RoomEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => WardEntity, (ward) => ward.rooms, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ward_id' })
  ward: WardEntity;

  @Index()
  @Column({ name: 'ward_id', type: 'uuid' })
  wardId: string;

  @Column({ type: 'varchar', length: 50 })
  roomNumber: string;

  @Column({ type: 'enum', enum: room_type, default: room_type.STANDARD })
  roomType: room_type;

  @Column({ type: 'int', default: 1 })
  capacity: number;

  /** JSON layout data for visual floor map rendering of bed positions */
  @Column({ type: 'jsonb', nullable: true })
  layoutData: any;

  @Column({ type: 'varchar', length: 50, nullable: true })
  floor: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @OneToMany(() => BedEntity, (bed) => bed.room)
  beds: BedEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
