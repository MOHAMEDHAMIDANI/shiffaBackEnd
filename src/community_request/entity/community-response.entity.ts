import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import { CommunityRequestEntity } from './community-request.entity';

@Entity('community_response')
@Unique(['request_id', 'responder_id'])
export class CommunityResponseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => CommunityRequestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'request_id' })
  request: CommunityRequestEntity;

  @Column()
  request_id: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'responder_id' })
  responder: UserEntity;

  @Column()
  responder_id: string;

  @Column({ type: 'text', nullable: true })
  message: string;

  @Column({ type: 'varchar', nullable: true })
  contactPhone: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
