import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ConversationType } from 'src/common/enum/all.enum';
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('conversation')
export class ConversationEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'enum', enum: ConversationType })
    type: ConversationType;

    @ManyToOne(() => ClinicEntity, { nullable: true })
    @JoinColumn({ name: 'clinic_id' })
    clinic: ClinicEntity;

    @Column({ name: 'clinic_id', nullable: true })
    @Index()
    clinicId: string;

    @Column({ type: 'varchar', length: 100, nullable: true })
    name: string;

    @Column({ type: 'text', nullable: true })
    description: string;

    @Column({ type: 'boolean', default: false })
    isGroup: boolean;

    // ⭐ NEW: Restrict to clinic staff only
    @Column({ type: 'boolean', default: false })
    isClinicStaffOnly: boolean;

    @Column({ type: 'uuid', nullable: true })
    @Index()
    appointmentId: string;

    @Column({ type: 'uuid', nullable: true })
    createdBy: string;

    @Column({ type: 'timestamptz', nullable: true })
    lastMessageAt: Date;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}
