import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { stock_item_type, stock_movement_type } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('clinic_stock_movement')
export class ClinicStockMovementEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Index()
  @Column({ name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({
    type: 'enum',
    enum: stock_item_type,
    default: stock_item_type.SUPPLY,
  })
  itemType: stock_item_type;

  @Index()
  @Column({ name: 'item_id' })
  itemId: string;

  @Column({
    type: 'enum',
    enum: stock_movement_type,
  })
  type: stock_movement_type;

  @Column({ type: 'int' })
  quantity: number;

  @Column({ type: 'int', default: 0 })
  previousQuantity: number;

  @Column({ type: 'int', default: 0 })
  newQuantity: number;

  @Column({ type: 'int', default: 0 })
  returnedQuantity: number;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Index()
  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'recipient_user_id' })
  recipientUser: UserEntity;

  @Index()
  @Column({ name: 'recipient_user_id', nullable: true })
  recipientUserId: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'boolean', default: false })
  needsReturn: boolean;

  @Column({ type: 'boolean', default: false })
  isReturned: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  returnedAt: Date | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'returned_by_user_id' })
  returnedByUser: UserEntity;

  @Index()
  @Column({ name: 'returned_by_user_id', nullable: true })
  returnedByUserId: string | null;

  @Index()
  @Column({ name: 'parent_movement_id', type: 'uuid', nullable: true })
  parentMovementId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
