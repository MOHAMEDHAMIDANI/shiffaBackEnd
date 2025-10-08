import { EntityRepository, Repository } from 'typeorm';
import { VideoConsultationEntity } from './entity/video_consultation.entity';

@EntityRepository(VideoConsultationEntity)
export class VideoConsultationRepository extends Repository<VideoConsultationEntity> {}
