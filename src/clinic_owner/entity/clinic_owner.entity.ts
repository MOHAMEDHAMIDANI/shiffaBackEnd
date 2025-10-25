import { UserEntity } from "src/user/entity/user.entity";
import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryGeneratedColumn } from "typeorm";

@Entity('clinic_owner')
export class ClinicOwnerEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @OneToOne(() => UserEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id' })
    user: UserEntity;

    @Column({ name: 'user_id', unique: true })
    @Index()
    userId: string;

    @Column({ type: 'varchar', length: 100, nullable: true })
    businessLicense: string;

    @Column({ type: 'text', nullable: true })
    taxId: string;

    @Column({ type: 'boolean', default: false })
    isVerified: boolean;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;
}