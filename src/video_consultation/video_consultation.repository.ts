import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VideoConsultationEntity } from './entity/video_consultation.entity';

@Injectable()
export class VideoConsultationRepository {
    constructor(
        @InjectRepository(VideoConsultationEntity)
        private readonly videoConsultationRepository: Repository<VideoConsultationEntity>,
    ) { }
}
