import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('video_consultation')
export class VideoConsultationEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
