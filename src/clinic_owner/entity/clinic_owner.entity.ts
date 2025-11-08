// src/clinic-owner/entity/clinic-owner.entity.ts
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('clinic_owner')
export class ClinicOwnerEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => UserEntity, { onDelete: 'CASCADE', eager: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  @OneToMany(() => ClinicEntity, clinic => clinic.owner)
  clinics: ClinicEntity[];

  @Column({ type: 'varchar', length: 100, nullable: true })
  businessLicense: string;

  @Column({ type: 'text', nullable: true })
  taxId: string;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'int', default: 1 })
  maxClinics: number;
}