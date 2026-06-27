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
import { DepartmentEntity } from './department.entity';
import { RoomEntity } from './room.entity';

@Entity('ward')
@Index(['departmentId', 'name'])
export class WardEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DepartmentEntity, (dept) => dept.wards, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'department_id' })
  department: DepartmentEntity;

  @Index()
  @Column({ name: 'department_id', type: 'uuid' })
  departmentId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  /** Total bed capacity for this ward */
  @Column({ type: 'int', default: 0 })
  capacity: number;

  @Column({ type: 'varchar', length: 50, nullable: true })
  floor: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'jsonb', nullable: true })
  layoutData: any;

  @OneToMany(() => RoomEntity, (room) => room.ward)
  rooms: RoomEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
