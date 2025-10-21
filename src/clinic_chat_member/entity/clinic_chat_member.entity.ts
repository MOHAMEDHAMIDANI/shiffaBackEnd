import { ClinicChatRoomEntity } from 'src/clinic_chat_room/entity/clinic_chat_room.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';

@Entity('clinic_chat_member')
@Index(['roomId', 'doctorId'], { unique: true })
export class ClinicChatMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicChatRoomEntity)
  @JoinColumn({ name: 'room_id' })
  room: ClinicChatRoomEntity;

  @Column({ name: 'room_id' })
  roomId: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  joinedAt: Date;

  @Column({ type: 'varchar', length: 20, default: 'MEMBER' })
  role: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastReadAt: Date;
}