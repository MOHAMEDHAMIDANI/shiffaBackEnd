import { UserEntity } from 'src/user/entity/user.entity';
import { LaboratoryBranchEntity } from './laboratory_branch.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';

@Entity('laboratory')
export class LaboratoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id' })
  owner: UserEntity;

  @Index()
  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @OneToMany(() => LaboratoryBranchEntity, (branch) => branch.laboratory)
  branches: LaboratoryBranchEntity[];

  @Column({ type: 'varchar', length: 150, nullable: true })
  accreditation: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  /** Pre-defined test catalog: [{ name, code, category, price, turnaroundHours }] */
  @Column({ type: 'jsonb', nullable: true, default: [] })
  availableTests: any[];

  @Column({ type: 'text', nullable: true })
  logoImageUrl: string;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
